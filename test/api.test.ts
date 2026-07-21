import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWebApp } from '../src/http/webserver.js';
import { MapStore } from '../src/store.js';

let server: Server;
let base: string;
let store: MapStore;

beforeAll(async () => {
  store = MapStore.inMemory();
  await store.ingest(
    'demo',
    'Climate science studies temperature trends. Financial markets trade derivatives. The model connects climate and markets.',
  );
  const app = createWebApp(store, 0);
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe('REST API', () => {
  it('reports auth disabled when no Google credentials are set', async () => {
    const me = await (await fetch(`${base}/api/me`)).json();
    expect(me.authEnabled).toBe(false);
    expect(me.user).toBeNull();
    expect(me.knowledgeMapId).toBe('knowledge');
  });

  it('lists maps', async () => {
    const maps = await (await fetch(`${base}/api/maps`)).json();
    expect(maps).toHaveLength(1);
    expect(maps[0].id).toBe('demo');
    expect(maps[0].concepts).toBeGreaterThan(3);
  });

  it('returns full graph + analysis for a map', async () => {
    const detail = await (await fetch(`${base}/api/maps/demo`)).json();
    expect(detail.nodes.length).toBeGreaterThan(3);
    expect(detail.edges.length).toBeGreaterThan(3);
    expect(detail.analysis.clusters.length).toBeGreaterThan(0);
    expect(detail.analysis.structure).toBeDefined();
    expect(detail.nodes[0]).toHaveProperty('cluster');
    expect(detail.analysis.blindSpots).toBeDefined();
  });

  it('404s on unknown maps', async () => {
    const res = await fetch(`${base}/api/maps/none`);
    expect(res.status).toBe(404);
  });

  it('ingests text via POST', async () => {
    const res = await fetch(`${base}/api/maps/fresh/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Graphs reveal hidden structure.' }),
    });
    expect(res.status).toBe(200);
    const maps = await (await fetch(`${base}/api/maps`)).json();
    expect(maps.map((m: { id: string }) => m.id)).toContain('fresh');
  });

  it('rejects bad ingest bodies', async () => {
    const res = await fetch(`${base}/api/maps/x/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('deletes maps', async () => {
    await fetch(`${base}/api/maps/fresh`, { method: 'DELETE' });
    const maps = await (await fetch(`${base}/api/maps`)).json();
    expect(maps.map((m: { id: string }) => m.id)).not.toContain('fresh');
  });

  it('serves MCP over streamable HTTP on /mcp', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'test', version: '1.0.0' },
        },
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.serverInfo.name).toBe('reasoning-maps');
  });

  it('rejects non-POST on /mcp', async () => {
    const res = await fetch(`${base}/mcp`);
    expect(res.status).toBe(405);
  });
});

describe('REST API with auth enabled', () => {
  it('blocks /api/maps without a session but leaves /api/me open', async () => {
    process.env.GOOGLE_CLIENT_ID = 'test-client';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    try {
      const app = createWebApp(MapStore.inMemory(), 0);
      const authServer: Server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
      });
      const authBase = `http://127.0.0.1:${(authServer.address() as AddressInfo).port}`;

      const me = await (await fetch(`${authBase}/api/me`)).json();
      expect(me.authEnabled).toBe(true);

      const blocked = await fetch(`${authBase}/api/maps`);
      expect(blocked.status).toBe(401);

      const redirect = await fetch(`${authBase}/auth/google`, {
        redirect: 'manual',
      });
      expect(redirect.status).toBe(302);
      expect(redirect.headers.get('location')).toContain(
        'accounts.google.com',
      );

      authServer.close();
    } finally {
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;
    }
  });
});
