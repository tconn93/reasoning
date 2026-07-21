import fs from 'node:fs';
import path from 'node:path';
import type { MapRecord, StorageBackend } from './backend.js';

/**
 * One JSON file per map. Writes are atomic (tmp + rename); versions are
 * file mtimes, so co-located processes pick up each other's changes.
 */
export class FileBackend implements StorageBackend {
  constructor(private readonly dataDir: string) {}

  async init(): Promise<void> {
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  private fileFor(id: string): string {
    return path.join(this.dataDir, encodeURIComponent(id) + '.json');
  }

  async index(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    let entries: string[];
    try {
      entries = fs.readdirSync(this.dataDir);
    } catch {
      return out;
    }
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      try {
        const mtime = fs.statSync(path.join(this.dataDir, entry)).mtimeMs;
        out.set(decodeURIComponent(entry.slice(0, -'.json'.length)), String(mtime));
      } catch {
        // raced with a delete
      }
    }
    return out;
  }

  async load(id: string): Promise<MapRecord | null> {
    try {
      return JSON.parse(fs.readFileSync(this.fileFor(id), 'utf8')) as MapRecord;
    } catch {
      return null;
    }
  }

  async save(record: MapRecord): Promise<string | null> {
    const file = this.fileFor(record.id);
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(record));
    fs.renameSync(tmp, file);
    return String(fs.statSync(file).mtimeMs);
  }

  async remove(id: string): Promise<void> {
    try {
      fs.unlinkSync(this.fileFor(id));
    } catch {
      // already gone
    }
  }

  async close(): Promise<void> {}

  describe(): string {
    return `files in ${this.dataDir}`;
  }
}
