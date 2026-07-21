import type { ConceptGraph } from '../graph/builder.js';

/** Serialized form of a reasoning map, as stored by any backend. */
export interface MapRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  ingestions: number;
  totalChars: number;
  graph: ReturnType<ConceptGraph['export']>;
}

/**
 * Pluggable persistence for the MapStore.
 *
 * Selection is env-driven (see createStore in store.ts):
 *   DATABASE_URL set   -> PostgresBackend (multi-host deployments)
 *   otherwise          -> FileBackend     (zero-config local persistence)
 *   MemoryBackend      -> tests / explicitly ephemeral instances
 *
 * `index()` returns an opaque version per map id; the store reloads a map
 * whenever its version changes, which is how separate processes (stdio MCP,
 * web server) observe each other's writes.
 */
export interface StorageBackend {
  init(): Promise<void>;
  index(): Promise<Map<string, string>>;
  load(id: string): Promise<MapRecord | null>;
  /** Returns the new version, or null if this backend does not persist. */
  save(record: MapRecord): Promise<string | null>;
  remove(id: string): Promise<void>;
  close(): Promise<void>;
  /** Human-readable location, for startup logging. */
  describe(): string;
}

/** No persistence: maps live only in the owning MapStore's cache. */
export class MemoryBackend implements StorageBackend {
  async init(): Promise<void> {}
  async index(): Promise<Map<string, string>> {
    return new Map();
  }
  async load(): Promise<MapRecord | null> {
    return null;
  }
  async save(): Promise<string | null> {
    return null;
  }
  async remove(): Promise<void> {}
  async close(): Promise<void> {}
  describe(): string {
    return 'in-memory (ephemeral)';
  }
}
