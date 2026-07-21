import pg from 'pg';
import type { MapRecord, StorageBackend } from './backend.js';

/**
 * PostgreSQL persistence, enabled by setting DATABASE_URL. This is the
 * backend for multi-host deployments: any number of MCP processes, web
 * servers, or machines share one source of truth.
 *
 * The schema is created automatically on startup. Versions are
 * updated_at + counters, so other processes reload a map after any write.
 */
export class PostgresBackend implements StorageBackend {
  private pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({
      connectionString,
      max: Number(process.env.PGPOOL_MAX ?? 5),
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS reasoning_maps (
        id          TEXT PRIMARY KEY,
        created_at  TIMESTAMPTZ NOT NULL,
        updated_at  TIMESTAMPTZ NOT NULL,
        ingestions  INTEGER NOT NULL,
        total_chars BIGINT NOT NULL,
        graph       JSONB NOT NULL
      )
    `);
  }

  private static version(row: {
    updated_at: Date | string;
    ingestions: number | string;
    total_chars: number | string;
  }): string {
    const updated =
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at);
    return `${updated}|${row.ingestions}|${row.total_chars}`;
  }

  async index(): Promise<Map<string, string>> {
    const result = await this.pool.query(
      'SELECT id, updated_at, ingestions, total_chars FROM reasoning_maps',
    );
    const out = new Map<string, string>();
    for (const row of result.rows) {
      out.set(row.id as string, PostgresBackend.version(row));
    }
    return out;
  }

  async load(id: string): Promise<MapRecord | null> {
    const result = await this.pool.query(
      'SELECT id, created_at, updated_at, ingestions, total_chars, graph FROM reasoning_maps WHERE id = $1',
      [id],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      createdAt: (row.created_at as Date).toISOString(),
      updatedAt: (row.updated_at as Date).toISOString(),
      ingestions: row.ingestions,
      totalChars: Number(row.total_chars),
      graph: row.graph,
    };
  }

  async save(record: MapRecord): Promise<string | null> {
    await this.pool.query(
      `INSERT INTO reasoning_maps (id, created_at, updated_at, ingestions, total_chars, graph)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         updated_at = EXCLUDED.updated_at,
         ingestions = EXCLUDED.ingestions,
         total_chars = EXCLUDED.total_chars,
         graph = EXCLUDED.graph`,
      [
        record.id,
        record.createdAt,
        record.updatedAt,
        record.ingestions,
        record.totalChars,
        JSON.stringify(record.graph),
      ],
    );
    return PostgresBackend.version({
      updated_at: record.updatedAt,
      ingestions: record.ingestions,
      total_chars: record.totalChars,
    });
  }

  async remove(id: string): Promise<void> {
    await this.pool.query('DELETE FROM reasoning_maps WHERE id = $1', [id]);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  describe(): string {
    return 'PostgreSQL (DATABASE_URL)';
  }
}
