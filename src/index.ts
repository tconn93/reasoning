#!/usr/bin/env node
import 'dotenv/config';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';
import { MapStore } from './store.js';
import { startWebServer } from './http/webserver.js';

/**
 * Modes:
 *   reasoning-maps-mcp          MCP server over stdio (for MCP client configs)
 *   reasoning-maps-mcp serve    web UI + REST API + MCP over streamable HTTP
 *
 * Both modes share the same persistent on-disk map store
 * (REASONING_MAPS_DATA_DIR, default ~/.reasoning-maps), so maps created by
 * an LLM in one process are visible live in the web UI in another.
 */
async function main(): Promise<void> {
  const mode = process.argv[2] ?? 'stdio';
  const store = new MapStore();

  if (mode === 'serve') {
    startWebServer(store);
    return;
  }

  if (mode !== 'stdio') {
    console.error(`Unknown mode "${mode}". Use: reasoning-maps-mcp [serve]`);
    process.exit(1);
  }

  const server = createServer(store);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout carries the MCP protocol; all logging must go to stderr.
  console.error('reasoning-maps MCP server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
