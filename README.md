# Reasoning Maps MCP Server

An [MCP](https://modelcontextprotocol.io) server that boosts LLM reasoning with
**text network analysis** — inspired by
[InfraNodus](https://infranodus.com)-style reasoning maps, built from scratch.

It turns any text (a draft, an argument, research notes, or the LLM's own
chain-of-thought) into a **concept knowledge graph** and runs real network
science on it:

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

## How the graph is built

Text → statements (paragraphs) → sentences → concept tokens (stopwords
removed, Porter-stemmed, frequent collocations like "machine learning" merged
via PMI/dominance). Concepts within a sliding window of 4 inside each sentence
are linked; closer pairs get higher edge weights (3 / 2 / 1). Repeated
ingestion into the same named map accumulates weights, so a map can grow with
the conversation.

## Tools

| Tool | Purpose |
| --- | --- |
| `analyze_text` | Ingest text into a named map and get the full structural overview |
| `add_thoughts` | Append new reasoning to a map and see how the structure changed |
| `find_gaps` | Under-connected cluster pairs + concrete bridging prompts |
| `detect_blind_spots` | Underdeveloped concepts, latent bridges, peripheral clusters, islands |
| `generate_questions` | Research questions derived from gaps and blind spots |
| `key_concepts` | Concepts ranked by betweenness centrality |
| `diagnose_reasoning` | Biased / focused / diversified / dispersed verdict with metrics and a corrective strategy |
| `get_map` | Export as markdown summary, JSON (nodes/edges/clusters), or Mermaid diagram |
| `compare_maps` | Conceptual overlap and unique clusters between two maps |
| `list_maps` / `delete_map` | Map registry management |

Also ships a `think-with-map` **prompt**: a complete metacognitive workflow
(externalize → diagnose → bridge gaps → cover blind spots → iterate → answer).

## Install & run

```bash
npm install
npm run build
```

### Claude Desktop / Claude Code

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

Or with Claude Code: `claude mcp add reasoning-maps -- node /absolute/path/to/reasoning/dist/index.js`

### Any MCP client

The server speaks MCP over stdio. `scripts/smoke.mjs` shows a minimal client
session.

## Example workflow

1. `analyze_text` your current thinking → see clusters + a `DIVERSIFIED`/`BIASED`/… verdict
2. `find_gaps` → "clusters *ai / models* and *communication / teams* are 0.0× as connected as expected — what mechanism links them?"
3. Reason about the bridging prompt, `add_thoughts` the answer
4. `detect_blind_spots` → "*regulation* is mentioned 4× but structurally peripheral"
5. `generate_questions` → pick the strongest question, answer it, repeat
6. `diagnose_reasoning` until the structure is healthy, then conclude

## Development

```bash
npm test          # vitest: unit + end-to-end (in-memory MCP transport)
npm run lint      # tsc --noEmit
npm run dev       # run from source via tsx
node scripts/smoke.mjs  # live stdio smoke test against dist/
```

No external services, no API keys; everything (tokenizer, stemmer, Louvain,
betweenness) runs locally. State is in-memory per server process, with
per-map and per-call size limits.
