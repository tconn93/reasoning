# Reasoning Maps

Knowledge-graph reasoning tools for LLMs — an [MCP](https://modelcontextprotocol.io)
server, REST API, and web UI in one app, inspired by
[InfraNodus](https://infranodus.com)-style reasoning maps and built from scratch.

Any text (a draft, an argument, research notes, or the LLM's own
chain-of-thought) becomes a **concept knowledge graph**, persisted on disk and
analyzed with real network science:

- **Topical clusters** — Louvain community detection over a co-occurrence graph
- **Influential concepts** — betweenness centrality finds the load-bearing
  junctions of an argument
- **Structural gaps** — cluster pairs connected far below a configuration-model
  expectation (Burt's *structural holes*: where novel ideas live)
- **Blind spots** — concepts mentioned often but never integrated, latent
  bridges, abandoned topic islands
- **Discourse diagnosis** — is the reasoning *biased*, *focused*,
  *diversified*, or *dispersed*? (modularity + cluster-dominance thresholds)

Linear chain-of-thought hides its own holes. Projecting it into a non-linear
graph makes the holes measurable — and gives the LLM concrete, structural
targets for the next reasoning step.

## Architecture

```
                      ┌────────────────────────────────────────┐
 LLM (stdio MCP) ───► │            persistent MapStore         │ ◄─── LLM (HTTP MCP, /mcp)
                      │                                        │ ◄─── LLM (stdio→HTTP bridge)
 Web UI (React) ───►  │   storage backend (env-selected):      │
                      │    · JSON files  (default)             │ ◄─── REST API (/api)
                      │    · PostgreSQL  (DATABASE_URL)        │
                      └────────────────────────────────────────┘
```

**Stateful by design.** Maps survive process restarts and conversations, so a
map built by the LLM in one chat is still there in the next, and the web UI
(a separate process) watches LLM activity live. Two storage backends, chosen
by environment:

- **Files** (default): one JSON file per map in `REASONING_MAPS_DATA_DIR`
  (default `~/.reasoning-maps`), atomic writes, mtime-based reloads — perfect
  for a single machine, zero configuration.
- **PostgreSQL** (set `DATABASE_URL`): maps live in a `reasoning_maps` table
  (created automatically) — use this when multiple machines or processes on
  different hosts share one deployment. Covered by real Postgres tests in CI.

**HTTP when you need it.** Every mode of communication is available:
stdio MCP with local storage, MCP over streamable HTTP at `/mcp`, and a
**stdio→HTTP bridge** (`connect` mode, or `REASONING_MAPS_URL`) that lets a
stdio-only MCP client on any machine talk to the central server over HTTP —
no shared filesystem required.

The reserved **`knowledge`** map is a long-term relationship graph of every
prompt you send to AI: the `log_prompt` tool tells the LLM to record each
substantive user message there, and the UI pins it at the top.

## MCP tools

| Tool | Purpose |
| --- | --- |
| `analyze_text` | Ingest text into a named map and get the full structural overview |
| `add_thoughts` | Append new reasoning to a map and see how the structure changed |
| `log_prompt` | Record the user's prompt into the persistent `knowledge` graph |
| `find_gaps` | Under-connected cluster pairs + concrete bridging prompts |
| `detect_blind_spots` | Underdeveloped concepts, latent bridges, peripheral clusters, islands |
| `generate_questions` | Research questions derived from gaps and blind spots |
| `key_concepts` | Concepts ranked by betweenness centrality |
| `diagnose_reasoning` | Biased / focused / diversified / dispersed verdict with metrics and a corrective strategy |
| `get_map` | Export as markdown summary, JSON, or Mermaid diagram |
| `compare_maps` | Conceptual overlap and unique clusters between two maps |
| `list_maps` / `delete_map` | Map registry management |

Also ships a `think-with-map` **prompt**: a complete metacognitive workflow
(externalize → diagnose → bridge gaps → cover blind spots → iterate → answer).

## Install & build

```bash
npm install && npm run build          # backend (Express TS + MCP server)
cd web && npm install && cd ..
npm run build:web                     # frontend (Vite + React TS)
```

## Run

### Web UI + API + HTTP MCP (one process)

```bash
node dist/index.js serve              # http://localhost:3000
```

- **UI** `http://localhost:3000/` — interactive force-directed reasoning map
  (sigma.js), cluster colors, structure badge, gaps & blind-spot panels,
  add-text box, ~5s live polling of LLM activity
- **API** `GET /api/maps`, `GET /api/maps/:id` (nodes/edges/analysis JSON),
  `POST /api/maps/:id/ingest`, `DELETE /api/maps/:id`, `GET /api/me`
- **MCP** `http://localhost:3000/mcp` — streamable HTTP transport for MCP
  clients that prefer HTTP over stdio

### Stdio MCP (classic client config)

```json
{
  "mcpServers": {
    "reasoning-maps": {
      "command": "node",
      "args": ["/absolute/path/to/reasoning/dist/index.js"]
    }
  }
}
```

Or: `claude mcp add reasoning-maps -- node /absolute/path/to/reasoning/dist/index.js`

### Stdio→HTTP bridge (remote server, stdio-only client)

```bash
node dist/index.js connect http://your-server:3000/mcp
```

or set `REASONING_MAPS_URL` in the client config env — plain stdio mode then
forwards everything over HTTP:

```json
{
  "mcpServers": {
    "reasoning-maps": {
      "command": "node",
      "args": ["/absolute/path/to/reasoning/dist/index.js"],
      "env": { "REASONING_MAPS_URL": "http://your-server:3000/mcp" }
    }
  }
}
```

If the server sets `MCP_TOKEN`, give the bridge the same `MCP_TOKEN` env var.

All modes share the same store — run `serve` somewhere, point your LLM at
stdio, `/mcp`, or the bridge, and watch the graphs grow in the browser.

### PostgreSQL

```bash
DATABASE_URL=postgres://user:pass@host:5432/db node dist/index.js serve
```

The `reasoning_maps` table is created on startup. Any number of `serve` and
stdio processes (on any hosts) pointing at the same database share state.

### Frontend dev mode

```bash
node dist/index.js serve   # backend on :3000
cd web && npm run dev      # Vite on :5173, proxies /api, /auth, /mcp
```

## Google OAuth (feature toggle)

Auth code paths activate **only** when `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are set (see `.env.example`). Without them the UI/API
are open. With them:

- `/api/*` (except `/api/me`) requires a signed session cookie
- the UI shows a "Sign in with Google" screen
- optional `GOOGLE_ALLOWED_EMAILS` restricts which accounts may sign in
- register `{BASE_URL}/auth/google/callback` as the redirect URI in Google
  Cloud Console

The `/mcp` endpoint is cookie-free by design (MCP clients can't do a browser
OAuth dance); set `MCP_TOKEN` to require a bearer token there.

## Development

```bash
npm test                # vitest: text pipeline, graph analysis, persistence,
                        # REST API, auth toggle, end-to-end MCP (in-memory + HTTP)
npm run lint            # tsc --noEmit
node scripts/smoke.mjs  # live stdio smoke test against dist/
```

Everything (tokenizer, Porter stemmer, Louvain, betweenness) runs locally.
