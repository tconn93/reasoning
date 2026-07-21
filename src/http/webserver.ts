import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer as createMcpServer } from '../server.js';
import type { MapStore } from '../store.js';
import { createAuth } from './auth.js';
import { createApiRouter } from './api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * One app, three faces:
 *  - /api/*  JSON REST API for the web UI
 *  - /mcp    MCP over Streamable HTTP (stateless; same persistent store)
 *  - /*      the built Vite/React UI
 *
 * Google OAuth activates only when GOOGLE_CLIENT_ID/SECRET are configured
 * (see auth.ts). The /mcp endpoint is not cookie-authenticated (MCP clients
 * cannot do a browser OAuth dance) — set MCP_TOKEN to require a bearer
 * token there instead.
 */
export function createWebApp(store: MapStore, port: number): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  const auth = createAuth(port);
  app.use(auth.router);
  app.use(createApiRouter(store, auth));

  const mcpToken = process.env.MCP_TOKEN;
  app.post('/mcp', async (req, res) => {
    if (mcpToken && req.headers.authorization !== `Bearer ${mcpToken}`) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'invalid or missing bearer token' },
        id: null,
      });
      return;
    }
    try {
      // Stateless mode: a fresh server+transport per request; all real
      // state lives in the shared persistent MapStore.
      const mcpServer = createMcpServer(store);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on('close', () => {
        void transport.close();
        void mcpServer.close();
      });
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error('mcp: request failed:', error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'internal server error' },
          id: null,
        });
      }
    }
  });
  app.all('/mcp', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'stateless server: POST only' },
      id: null,
    });
  });

  // Static UI (built by `npm run build` in web/).
  const webDist = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    // SPA fallback for client-side routes.
    app.use((req, res, next) => {
      if (req.method === 'GET' && req.accepts('html')) {
        res.sendFile(path.join(webDist, 'index.html'));
        return;
      }
      next();
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .send(
          'reasoning-maps API is running. The web UI is not built yet — run: cd web && npm install && npm run build',
        );
    });
  }

  // JSON error handler: async route rejections (e.g. storage failures)
  // land here instead of Express's HTML error page.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('http: unhandled error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'internal server error',
      });
    }
  });

  return app;
}

export function startWebServer(store: MapStore): void {
  const port = Number(process.env.PORT ?? 3000);
  const app = createWebApp(store, port);
  app.listen(port, () => {
    console.error(`reasoning-maps web server on http://localhost:${port}`);
    console.error(`  UI:   http://localhost:${port}/`);
    console.error(`  API:  http://localhost:${port}/api/maps`);
    console.error(`  MCP:  http://localhost:${port}/mcp (streamable HTTP)`);
  });
}
