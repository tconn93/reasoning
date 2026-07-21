import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KNOWLEDGE_MAP, MapStore } from '../src/store.js';
import { stem } from '../src/text/stem.js';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-store-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('MapStore persistence', () => {
  it('persists maps across store instances (process restarts)', () => {
    const store1 = new MapStore(dir);
    store1.ingest('argument', 'Climate warming affects temperature trends.');

    const store2 = new MapStore(dir);
    const map = store2.require('argument');
    expect(map.graph.hasNode(stem('climate'))).toBe(true);
    expect(map.ingestions).toBe(1);
    expect(map.graph.getNodeAttribute(stem('climate'), 'label')).toBe('climate');
  });

  it('sees changes written by a second store instance (other process)', () => {
    const storeA = new MapStore(dir);
    const storeB = new MapStore(dir);

    storeA.ingest('shared', 'Alpha beta gamma.');
    // storeB was constructed before the write; refresh happens on read.
    expect(storeB.require('shared').graph.order).toBe(3);

    storeA.ingest('shared', 'Delta epsilon.');
    expect(storeB.require('shared').graph.order).toBe(5);
  });

  it('propagates deletions between instances', () => {
    const storeA = new MapStore(dir);
    const storeB = new MapStore(dir);
    storeA.ingest('doomed', 'Some text here.');
    expect(storeB.get('doomed')).toBeDefined();
    storeA.delete('doomed');
    expect(storeB.get('doomed')).toBeUndefined();
  });

  it('accumulates edge weights across restarts', () => {
    const store1 = new MapStore(dir);
    store1.ingest('m', 'Alpha beta.');
    const store2 = new MapStore(dir);
    store2.ingest('m', 'Alpha beta.');
    expect(
      store2.require('m').graph.getEdgeAttribute(stem('alpha'), stem('beta'), 'weight'),
    ).toBe(6);
  });

  it('handles map ids that need filename encoding', () => {
    const store1 = new MapStore(dir);
    store1.ingest('my project: notes v1.2', 'Concept graph analysis.');
    const store2 = new MapStore(dir);
    expect(store2.get('my project: notes v1.2')).toBeDefined();
  });

  it('in-memory mode (dataDir null) writes nothing to disk', () => {
    const store = new MapStore(null);
    store.ingest('mem', 'Alpha beta.');
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  it('exposes the knowledge map like any other map', () => {
    const store = new MapStore(dir);
    store.ingest(KNOWLEDGE_MAP, 'How do neural networks learn representations?');
    const listed = store.list().map((m) => m.id);
    expect(listed).toContain(KNOWLEDGE_MAP);
  });
});
