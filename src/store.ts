import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConceptGraph, ingestText, type ConceptGraph } from './graph/builder.js';

export interface ReasoningMap {
  id: string;
  graph: ConceptGraph;
  createdAt: Date;
  updatedAt: Date;
  ingestions: number;
  totalChars: number;
}

/** Reserved map that accumulates every prompt the user sends to the AI. */
export const KNOWLEDGE_MAP = 'knowledge';

const MAX_MAPS = 200;
const MAX_CHARS_PER_MAP = 2_000_000;
export const MAX_CHARS_PER_CALL = 300_000;

interface MapFile {
  version: 1;
  id: string;
  createdAt: string;
  updatedAt: string;
  ingestions: number;
  totalChars: number;
  graph: ReturnType<ConceptGraph['export']>;
}

export function defaultDataDir(): string {
  return (
    process.env.REASONING_MAPS_DATA_DIR ??
    path.join(os.homedir(), '.reasoning-maps')
  );
}

/**
 * Registry of named reasoning maps, persisted to disk as one JSON file per
 * map. Persistence makes the MCP server stateful across processes and
 * conversations: a map created in one chat session is available in the
 * next, and the web UI (a separate process) sees live LLM activity.
 *
 * Multi-process safety: every public read checks file mtimes and reloads
 * anything another process changed. Writes are atomic (tmp file + rename).
 *
 * Pass `dataDir: null` for a purely in-memory store (tests).
 */
export class MapStore {
  private maps = new Map<string, ReasoningMap>();
  private fileMtimes = new Map<string, number>();
  private readonly dataDir: string | null;

  constructor(dataDir: string | null | undefined = defaultDataDir()) {
    this.dataDir = dataDir ?? null;
    if (this.dataDir) {
      fs.mkdirSync(this.dataDir, { recursive: true });
      this.refresh();
    }
  }

  get(id: string): ReasoningMap | undefined {
    this.refresh();
    return this.maps.get(id);
  }

  require(id: string): ReasoningMap {
    const map = this.get(id);
    if (!map) {
      const known = [...this.maps.keys()];
      throw new Error(
        `No reasoning map named "${id}". ` +
          (known.length > 0
            ? `Known maps: ${known.join(', ')}.`
            : 'No maps exist yet — create one with analyze_text or add_thoughts.'),
      );
    }
    return map;
  }

  getOrCreate(id: string): ReasoningMap {
    this.refresh();
    let map = this.maps.get(id);
    if (!map) {
      map = {
        id,
        graph: createConceptGraph(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ingestions: 0,
        totalChars: 0,
      };
      this.maps.set(id, map);
      this.evictIfNeeded();
    }
    return map;
  }

  ingest(id: string, text: string): ReturnType<typeof ingestText> {
    if (text.length > MAX_CHARS_PER_CALL) {
      throw new Error(
        `Text too large (${text.length} chars). Max per call is ${MAX_CHARS_PER_CALL}. Split it into multiple add_thoughts calls.`,
      );
    }
    const map = this.getOrCreate(id);
    if (map.totalChars + text.length > MAX_CHARS_PER_MAP) {
      throw new Error(
        `Map "${id}" would exceed the ${MAX_CHARS_PER_MAP}-character limit. Start a new map or delete this one.`,
      );
    }
    const stats = ingestText(map.graph, text);
    map.updatedAt = new Date();
    map.ingestions += 1;
    map.totalChars += text.length;
    this.save(map);
    return stats;
  }

  delete(id: string): boolean {
    this.refresh();
    const existed = this.maps.delete(id);
    if (this.dataDir) {
      const file = this.fileFor(id);
      this.fileMtimes.delete(file);
      try {
        fs.unlinkSync(file);
      } catch {
        // already gone
      }
    }
    return existed;
  }

  list(): ReasoningMap[] {
    this.refresh();
    return [...this.maps.values()].sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  }

  private fileFor(id: string): string {
    if (!this.dataDir) throw new Error('in-memory store has no files');
    return path.join(this.dataDir, encodeURIComponent(id) + '.json');
  }

  private save(map: ReasoningMap): void {
    if (!this.dataDir) return;
    const payload: MapFile = {
      version: 1,
      id: map.id,
      createdAt: map.createdAt.toISOString(),
      updatedAt: map.updatedAt.toISOString(),
      ingestions: map.ingestions,
      totalChars: map.totalChars,
      graph: map.graph.export(),
    };
    const file = this.fileFor(map.id);
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(payload));
    fs.renameSync(tmp, file);
    this.fileMtimes.set(file, fs.statSync(file).mtimeMs);
  }

  /** Reload maps whose files were created/changed/removed by other processes. */
  private refresh(): void {
    if (!this.dataDir) return;

    let entries: string[];
    try {
      entries = fs.readdirSync(this.dataDir);
    } catch {
      return;
    }

    const seen = new Set<string>();
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const file = path.join(this.dataDir, entry);
      seen.add(file);
      let mtime: number;
      try {
        mtime = fs.statSync(file).mtimeMs;
      } catch {
        continue;
      }
      if (this.fileMtimes.get(file) === mtime) continue;
      try {
        const payload = JSON.parse(fs.readFileSync(file, 'utf8')) as MapFile;
        const graph = createConceptGraph();
        graph.import(payload.graph);
        this.maps.set(payload.id, {
          id: payload.id,
          graph,
          createdAt: new Date(payload.createdAt),
          updatedAt: new Date(payload.updatedAt),
          ingestions: payload.ingestions,
          totalChars: payload.totalChars,
        });
        this.fileMtimes.set(file, mtime);
      } catch (error) {
        console.error(`Skipping unreadable map file ${file}:`, error);
      }
    }

    // Drop maps whose files were deleted by another process.
    for (const trackedFile of [...this.fileMtimes.keys()]) {
      if (!seen.has(trackedFile)) {
        this.fileMtimes.delete(trackedFile);
        const id = decodeURIComponent(
          path.basename(trackedFile, '.json'),
        );
        this.maps.delete(id);
      }
    }
  }

  private evictIfNeeded(): void {
    if (this.maps.size <= MAX_MAPS) return;
    const evictable = [...this.maps.values()]
      .filter((m) => m.id !== KNOWLEDGE_MAP)
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
    const oldest = evictable[0];
    if (oldest) this.delete(oldest.id);
  }
}
