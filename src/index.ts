#!/usr/bin/env node
import 'dotenv/config';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';
import { createStore } from './store.js';
import { startWebServer } from './http/webserver.js';
import { createBridgeServer } from './bridge.js';

/**
 * Modes:
 *   reasoning-maps-mcp                MCP over stdio, local storage
 *   reasoning-maps-mcp serve          web UI + REST API + MCP over HTTP
 *   reasoning-maps-mcp connect <url>  MCP over stdio, forwarded via HTTP
 *                                     to a remote serve instance
 *
 * Storage backend (stdio + serve modes) is chosen by environment:
 *   DATABASE_URL set -> PostgreSQL (shared across hosts)
 *   otherwise        -> JSON files (REASONING_MAPS_DATA_DIR, default
 *                       ~/.reasoning-maps), shared across local processes
 *
 * If REASONING_MAPS_URL is set, plain stdio mode automatically bridges to
 * that remote /mcp endpoint over HTTP instead of using local storage.
 */
async function main(): Promise<void> {
  const mode = process.argv[2] ?? 'stdio';

  if (mode === 'serve') {
    const store = await createStore();
    startWebServer(store);
    return;
  }

  if (mode === 'connect' || (mode === 'stdio' && process.env.REASONING_MAPS_URL)) {
    const url = mode === 'connect' ? process.argv[3] : process.env.REASONING_MAPS_URL;
    if (!url) {
      console.error('Usage: reasoning-maps-mcp connect <http://host:port/mcp>');
      process.exit(1);
    }
    const server = await createBridgeServer(url, process.env.MCP_TOKEN);
    await server.connect(new StdioServerTransport());
    console.error(`reasoning-maps bridge on stdio -> ${url}`);
    return;
  }

  if (mode !== 'stdio') {
    console.error(`Unknown mode "${mode}". Use: reasoning-maps-mcp [serve | connect <url>]`);
    process.exit(1);
  }

  const store = await createStore();
  const server = createServer(store);
  await server.connect(new StdioServerTransport());
  // stdout carries the MCP protocol; all logging must go to stderr.
  console.error('reasoning-maps MCP server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
