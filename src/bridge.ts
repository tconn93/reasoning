import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';

const PassthroughResultSchema = z.object({}).passthrough();

/**
 * stdio -> HTTP bridge: presents a normal stdio MCP server locally and
 * forwards every request over Streamable HTTP to a remote reasoning-maps
 * server (the `serve` process, which owns the shared store — files or
 * PostgreSQL).
 *
 * This is how an MCP client that only speaks stdio (or a machine without
 * access to the shared storage) communicates over HTTP:
 *
 *   reasoning-maps-mcp connect https://maps.example.com/mcp
 *
 * or equivalently REASONING_MAPS_URL=... reasoning-maps-mcp. Set MCP_TOKEN
 * if the remote /mcp endpoint requires a bearer token.
 */
export async function createBridgeServer(
  url: string,
  token?: string,
): Promise<Server> {
  const client = new Client(
    { name: 'reasoning-maps-bridge', version: '1.0.0' },
    { capabilities: {} },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: token
        ? { headers: { Authorization: `Bearer ${token}` } }
        : undefined,
    }),
  );

  const remoteInfo = client.getServerVersion();
  const remoteCapabilities = client.getServerCapabilities() ?? {};

  const server = new Server(
    {
      name: remoteInfo?.name ?? 'reasoning-maps',
      version: remoteInfo?.version ?? '1.0.0',
    },
    { capabilities: remoteCapabilities },
  );

  // Forward every request verbatim; the remote's JSON-RPC errors propagate
  // back to the stdio client unchanged.
  server.fallbackRequestHandler = async (request) =>
    client.request(request, PassthroughResultSchema);

  server.onclose = () => {
    void client.close();
  };

  return server;
}
