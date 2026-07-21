import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KNOWLEDGE_MAP, MapStore } from '../src/store.js';
import { FileBackend } from '../src/storage/file.js';
import { stem } from '../src/text/stem.js';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-store-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

async function fileStore(): Promise<MapStore> {
  const store = new MapStore(new FileBackend(dir));
  await store.init();
  return store;
}

describe('MapStore persistence (file backend)', () => {
  it('persists maps across store instances (process restarts)', async () => {
    const store1 = await fileStore();
    await store1.ingest('argument', 'Climate warming affects temperature trends.');

    const store2 = await fileStore();
    const map = await store2.require('argument');
    expect(map.graph.hasNode(stem('climate'))).toBe(true);
    expect(map.ingestions).toBe(1);
    expect(map.graph.getNodeAttribute(stem('climate'), 'label')).toBe('climate');
  });

  it('sees changes written by a second store instance (other process)', async () => {
    const storeA = await fileStore();
    const storeB = await fileStore();

    await storeA.ingest('shared', 'Alpha beta gamma.');
    expect((await storeB.require('shared')).graph.order).toBe(3);

    await storeA.ingest('shared', 'Delta epsilon.');
    expect((await storeB.require('shared')).graph.order).toBe(5);
  });

  it('propagates deletions between instances', async () => {
    const storeA = await fileStore();
    const storeB = await fileStore();
    await storeA.ingest('doomed', 'Some text here.');
    expect(await storeB.get('doomed')).toBeDefined();
    await storeA.delete('doomed');
    expect(await storeB.get('doomed')).toBeUndefined();
  });

  it('accumulates edge weights across restarts', async () => {
    const store1 = await fileStore();
    await store1.ingest('m', 'Alpha beta.');
    const store2 = await fileStore();
    await store2.ingest('m', 'Alpha beta.');
    expect(
      (await store2.require('m')).graph.getEdgeAttribute(
        stem('alpha'),
        stem('beta'),
        'weight',
      ),
    ).toBe(6);
  });

  it('handles map ids that need filename encoding', async () => {
    const store1 = await fileStore();
    await store1.ingest('my project: notes v1.2', 'Concept graph analysis.');
    const store2 = await fileStore();
    expect(await store2.get('my project: notes v1.2')).toBeDefined();
  });

  it('in-memory store keeps maps but writes nothing to disk', async () => {
    const store = MapStore.inMemory();
    await store.init();
    await store.ingest('mem', 'Alpha beta.');
    expect(await store.get('mem')).toBeDefined();
    expect((await store.list()).map((m) => m.id)).toEqual(['mem']);
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  it('exposes the knowledge map like any other map', async () => {
    const store = await fileStore();
    await store.ingest(KNOWLEDGE_MAP, 'How do neural networks learn representations?');
    const listed = (await store.list()).map((m) => m.id);
    expect(listed).toContain(KNOWLEDGE_MAP);
  });

  it('serializes concurrent ingests into the same map', async () => {
    const store = await fileStore();
    await Promise.all([
      store.ingest('race', 'Alpha beta.'),
      store.ingest('race', 'Gamma delta.'),
      store.ingest('race', 'Epsilon zeta.'),
    ]);
    const map = await store.require('race');
    expect(map.ingestions).toBe(3);
    expect(map.graph.order).toBe(6);
  });
});
