import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MapStore } from '../src/store.js';
import { PostgresBackend } from '../src/storage/postgres.js';
import { stem } from '../src/text/stem.js';

/**
 * Runs only when TEST_DATABASE_URL points at a PostgreSQL instance
 * (CI provides one via a postgres service container).
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('MapStore persistence (PostgreSQL backend)', () => {
  let backends: PostgresBackend[] = [];

  async function pgStore(): Promise<MapStore> {
    const backend = new PostgresBackend(url!);
    backends.push(backend);
    const store = new MapStore(backend);
    await store.init();
    return store;
  }

  beforeAll(async () => {
    const backend = new PostgresBackend(url!);
    await backend.init();
    // Clean slate for this test run.
    const pool = (backend as unknown as { pool: { query: (q: string) => Promise<unknown> } }).pool;
    await pool.query('TRUNCATE reasoning_maps');
    await backend.close();
  });

  afterAll(async () => {
    for (const backend of backends) await backend.close();
    backends = [];
  });

  it('persists maps across store instances', async () => {
    const store1 = await pgStore();
    await store1.ingest('pg-map', 'Databases store persistent knowledge graphs.');

    const store2 = await pgStore();
    const map = await store2.require('pg-map');
    expect(map.graph.hasNode(stem('databases'))).toBe(true);
    expect(map.ingestions).toBe(1);
  });

  it('syncs writes between concurrent store instances', async () => {
    const storeA = await pgStore();
    const storeB = await pgStore();

    await storeA.ingest('pg-shared', 'Alpha beta gamma.');
    expect((await storeB.require('pg-shared')).graph.order).toBe(3);

    await storeA.ingest('pg-shared', 'Delta epsilon.');
    expect((await storeB.require('pg-shared')).graph.order).toBe(5);
  });

  it('propagates deletions', async () => {
    const storeA = await pgStore();
    const storeB = await pgStore();
    await storeA.ingest('pg-doomed', 'Temporary content here.');
    expect(await storeB.get('pg-doomed')).toBeDefined();
    await storeA.delete('pg-doomed');
    expect(await storeB.get('pg-doomed')).toBeUndefined();
  });

  it('round-trips graph attributes through JSONB', async () => {
    const store1 = await pgStore();
    await store1.ingest('pg-attrs', 'Machine learning transforms modern industry. Machine learning needs data. Machine learning models improve.');
    const store2 = await pgStore();
    const map = await store2.require('pg-attrs');
    const compound = stem('machine') + '_' + stem('learning');
    expect(map.graph.hasNode(compound)).toBe(true);
    expect(map.graph.getNodeAttribute(compound, 'label')).toBe('machine learning');
    expect(map.graph.getNodeAttribute(compound, 'contexts').length).toBeGreaterThan(0);
  });
});
