import { createConceptGraph, ingestText, type ConceptGraph } from './graph/builder.js';

export interface ReasoningMap {
  id: string;
  graph: ConceptGraph;
  createdAt: Date;
  updatedAt: Date;
  ingestions: number;
  totalChars: number;
}

const MAX_MAPS = 200;
const MAX_CHARS_PER_MAP = 2_000_000;
export const MAX_CHARS_PER_CALL = 300_000;

/**
 * In-memory registry of named reasoning maps. Maps accumulate text across
 * calls, letting an LLM build a knowledge graph of an evolving reasoning
 * session. Oldest-updated maps are evicted past MAX_MAPS.
 */
export class MapStore {
  private maps = new Map<string, ReasoningMap>();

  get(id: string): ReasoningMap | undefined {
    return this.maps.get(id);
  }

  require(id: string): ReasoningMap {
    const map = this.maps.get(id);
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
    return stats;
  }

  delete(id: string): boolean {
    return this.maps.delete(id);
  }

  list(): ReasoningMap[] {
    return [...this.maps.values()].sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  }

  private evictIfNeeded(): void {
    if (this.maps.size <= MAX_MAPS) return;
    const oldest = this.list().at(-1);
    if (oldest) this.maps.delete(oldest.id);
  }
}
