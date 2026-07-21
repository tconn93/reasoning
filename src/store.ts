import os from 'node:os';
import path from 'node:path';
import { createConceptGraph, ingestText, type ConceptGraph } from './graph/builder.js';
import { MemoryBackend, type MapRecord, type StorageBackend } from './storage/backend.js';
import { FileBackend } from './storage/file.js';
import { PostgresBackend } from './storage/postgres.js';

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

export function defaultDataDir(): string {
  return (
    process.env.REASONING_MAPS_DATA_DIR ??
    path.join(os.homedir(), '.reasoning-maps')
  );
}

/**
 * Choose a storage backend from the environment:
 * PostgreSQL when DATABASE_URL is set, local JSON files otherwise.
 */
export async function createStore(): Promise<MapStore> {
  const backend: StorageBackend = process.env.DATABASE_URL
    ? new PostgresBackend(process.env.DATABASE_URL)
    : new FileBackend(defaultDataDir());
  const store = new MapStore(backend);
  await store.init();
  console.error(`reasoning-maps storage: ${backend.describe()}`);
  return store;
}

/**
 * Registry of named reasoning maps on top of a pluggable persistence
 * backend (files, PostgreSQL, or memory — see storage/backend.ts).
 *
 * Statefulness is the point: maps survive process restarts and are shared
 * between the stdio MCP server, the HTTP MCP endpoint, and the web UI.
 * Every read re-indexes the backend and reloads maps whose version
 * changed, so separate processes (even on separate hosts, with Postgres)
 * observe each other's writes. Mutations are serialized per store
 * instance; cross-process writes are last-writer-wins per map.
 */
export class MapStore {
  private cache = new Map<string, ReasoningMap>();
  /** id -> backend version for maps known to be persisted */
  private versions = new Map<string, string>();
  private mutationQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly backend: StorageBackend = new MemoryBackend()) {}

  static inMemory(): MapStore {
    return new MapStore(new MemoryBackend());
  }

  async init(): Promise<void> {
    await this.backend.init();
    await this.refresh();
  }

  async close(): Promise<void> {
    await this.backend.close();
  }

  async get(id: string): Promise<ReasoningMap | undefined> {
    await this.refresh();
    return this.cache.get(id);
  }

  async require(id: string): Promise<ReasoningMap> {
    const map = await this.get(id);
    if (!map) {
      const known = [...this.cache.keys()];
      throw new Error(
        `No reasoning map named "${id}". ` +
          (known.length > 0
            ? `Known maps: ${known.join(', ')}.`
            : 'No maps exist yet — create one with analyze_text or add_thoughts.'),
      );
    }
    return map;
  }

  async ingest(id: string, text: string): Promise<ReturnType<typeof ingestText>> {
    return this.enqueue(async () => {
      if (text.length > MAX_CHARS_PER_CALL) {
        throw new Error(
          `Text too large (${text.length} chars). Max per call is ${MAX_CHARS_PER_CALL}. Split it into multiple add_thoughts calls.`,
        );
      }
      await this.refresh();
      let map = this.cache.get(id);
      if (!map) {
        map = {
          id,
          graph: createConceptGraph(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ingestions: 0,
          totalChars: 0,
        };
        this.cache.set(id, map);
        await this.evictIfNeeded();
      }
      if (map.totalChars + text.length > MAX_CHARS_PER_MAP) {
        throw new Error(
          `Map "${id}" would exceed the ${MAX_CHARS_PER_MAP}-character limit. Start a new map or delete this one.`,
        );
      }
      const stats = ingestText(map.graph, text);
      map.updatedAt = new Date();
      map.ingestions += 1;
      map.totalChars += text.length;
      const version = await this.backend.save(this.toRecord(map));
      if (version !== null) this.versions.set(id, version);
      return stats;
    });
  }

  async delete(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      await this.refresh();
      const existed = this.cache.delete(id);
      this.versions.delete(id);
      await this.backend.remove(id);
      return existed;
    });
  }

  async list(): Promise<ReasoningMap[]> {
    await this.refresh();
    return [...this.cache.values()].sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  }

  /** Serialize mutations so concurrent tool calls cannot interleave. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(fn, fn);
    this.mutationQueue = next.catch(() => undefined);
    return next;
  }

  private toRecord(map: ReasoningMap): MapRecord {
    return {
      id: map.id,
      createdAt: map.createdAt.toISOString(),
      updatedAt: map.updatedAt.toISOString(),
      ingestions: map.ingestions,
      totalChars: map.totalChars,
      graph: map.graph.export(),
    };
  }

  private fromRecord(record: MapRecord): ReasoningMap {
    const graph = createConceptGraph();
    graph.import(record.graph);
    return {
      id: record.id,
      graph,
      createdAt: new Date(record.createdAt),
      updatedAt: new Date(record.updatedAt),
      ingestions: record.ingestions,
      totalChars: record.totalChars,
    };
  }

  /** Sync the cache with maps other processes created/changed/deleted. */
  private async refresh(): Promise<void> {
    const index = await this.backend.index();

    for (const [id, version] of index) {
      if (this.versions.get(id) === version) continue;
      const record = await this.backend.load(id);
      if (!record) continue; // deleted between index and load
      try {
        this.cache.set(id, this.fromRecord(record));
        this.versions.set(id, version);
      } catch (error) {
        console.error(`Skipping unreadable map "${id}":`, error);
      }
    }

    // Drop maps that were persisted before but no longer exist. Maps that
    // were never persisted (memory backend) have no version entry and are
    // left alone.
    for (const id of [...this.versions.keys()]) {
      if (!index.has(id)) {
        this.versions.delete(id);
        this.cache.delete(id);
      }
    }
  }

  private async evictIfNeeded(): Promise<void> {
    if (this.cache.size <= MAX_MAPS) return;
    const evictable = [...this.cache.values()]
      .filter((m) => m.id !== KNOWLEDGE_MAP)
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
    const oldest = evictable[0];
    if (!oldest) return;
    this.cache.delete(oldest.id);
    this.versions.delete(oldest.id);
    await this.backend.remove(oldest.id);
  }
}
