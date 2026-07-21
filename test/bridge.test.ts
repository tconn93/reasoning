import type { AddressInfo } from 'node:net';
import type { Server as HttpServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createWebApp } from '../src/http/webserver.js';
import { createBridgeServer } from '../src/bridge.js';
import { MapStore } from '../src/store.js';

/**
 * End-to-end for HTTP communication: a stdio-style MCP client talks to the
 * bridge, which forwards everything over Streamable HTTP to a running web
 * server that owns the store.
 */
let httpServer: HttpServer;
let client: Client;

beforeAll(async () => {
  const store = MapStore.inMemory();
  await store.init();
  const app = createWebApp(store, 0);
  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, resolve);
  });
  const port = (httpServer.address() as AddressInfo).port;

  const bridge = await createBridgeServer(`http://127.0.0.1:${port}/mcp`);
  client = new Client({ name: 'bridge-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    bridge.connect(serverTransport),
    client.connect(clientTransport),
  ]);
});

afterAll(async () => {
  await client.close();
  httpServer.close();
});

describe('stdio -> HTTP bridge', () => {
  it('forwards tools/list to the remote server', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain('analyze_text');
    expect(tools.map((t) => t.name)).toContain('log_prompt');
  });

  it('forwards tool calls and returns real results', async () => {
    const result = await client.callTool({
      name: 'analyze_text',
      arguments: {
        map_id: 'bridged',
        text: 'Bridges forward requests over the network. Networks carry protocol messages.',
      },
    });
    const text = (result.content as { text: string }[])[0]!.text;
    expect(text).toContain('Reasoning map: bridged');
  });

  it('forwards errors from the remote server', async () => {
    const result = await client.callTool({
      name: 'find_gaps',
      arguments: { map_id: 'does-not-exist' },
    });
    expect(result.isError).toBe(true);
  });

  it('forwards prompt listing', async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toContain('think-with-map');
  });
});
