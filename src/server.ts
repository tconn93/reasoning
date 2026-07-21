import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { KNOWLEDGE_MAP, MapStore } from './store.js';
import { analyzeGraph, findBlindSpots } from './graph/analysis.js';
import {
  formatBlindSpots,
  formatConcepts,
  formatGaps,
  formatOverview,
  formatResearchQuestions,
} from './format.js';

const DEFAULT_MAP = 'session';

const mapIdSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[\w][\w .:\-]*$/, 'Map ids: letters, digits, spaces, . : - _')
  .describe(
    `Name of the reasoning map to operate on. Defaults to "${DEFAULT_MAP}". Use distinct ids to keep separate lines of inquiry apart.`,
  );

function ok(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

function toolError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
  };
}

export function createServer(store: MapStore = new MapStore()): McpServer {
  const server = new McpServer({
    name: 'reasoning-maps',
    version: '1.0.0',
  });

  server.registerTool(
    'analyze_text',
    {
      title: 'Analyze text as a reasoning map',
      description:
        'Convert text into a concept knowledge graph and analyze its structure: topical clusters (community detection), most influential concepts (betweenness centrality), discourse shape (biased / focused / diversified / dispersed), and the biggest structural gap. ' +
        'Use this FIRST on any substantial text — a draft, an argument, research notes, a problem statement, or your own reasoning so far — to see what the thinking is actually made of and where it is thin. ' +
        'Text accumulates into the named map, so repeated calls grow the same graph.',
      inputSchema: {
        text: z
          .string()
          .min(1)
          .describe('The text to analyze (plain text or markdown).'),
        map_id: mapIdSchema.optional(),
      },
    },
    async ({ text, map_id }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const stats = await store.ingest(id, text);
        const analysis = analyzeGraph((await store.require(id)).graph);
        const header = `Ingested ${stats.sentences} sentence(s): ${stats.newConcepts} new concepts, ${stats.occurrences} concept occurrences.`;
        return ok(formatOverview(id, analysis, header));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'add_thoughts',
    {
      title: 'Add thoughts to a reasoning map',
      description:
        'Append new text (ideas, counter-arguments, findings, next reasoning steps) to an existing reasoning map and get the updated structure. ' +
        'Use this continuously while thinking: externalize each reasoning step into the map, then check how the structure changed. ' +
        'This turns linear chain-of-thought into a non-linear knowledge graph that reveals what linear reasoning misses.',
      inputSchema: {
        text: z.string().min(1).describe('The new thoughts to add.'),
        map_id: mapIdSchema.optional(),
      },
    },
    async ({ text, map_id }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const stats = await store.ingest(id, text);
        const analysis = analyzeGraph((await store.require(id)).graph);
        const header = `Added ${stats.sentences} sentence(s), ${stats.newConcepts} new concept(s).`;
        return ok(formatOverview(id, analysis, header));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'find_gaps',
    {
      title: 'Find structural gaps',
      description:
        'Find pairs of topical clusters that are much less connected than network structure predicts — the structural gaps of the discourse. ' +
        'Per structural-holes theory these gaps are where novel, non-obvious ideas are most likely to be found. ' +
        'Returns concrete concept pairs to bridge and a bridging prompt for each gap. ' +
        'Use when you feel stuck, when reasoning is going in circles, or when you want a genuinely new angle.',
      inputSchema: { map_id: mapIdSchema.optional() },
    },
    async ({ map_id }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const analysis = analyzeGraph((await store.require(id)).graph);
        return ok(formatGaps(id, analysis.gaps));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'detect_blind_spots',
    {
      title: 'Detect blind spots',
      description:
        'Surface what the reasoning is systematically missing: concepts mentioned often but never integrated, rare concepts that already bridge many clusters (latent unifying frames), started-but-abandoned topic clusters, and disconnected idea islands. ' +
        'Use before finalizing any conclusion — it is a structural audit of what the argument names but does not actually engage with.',
      inputSchema: { map_id: mapIdSchema.optional() },
    },
    async ({ map_id }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const map = await store.require(id);
        const analysis = analyzeGraph(map.graph);
        const spots = findBlindSpots(map.graph, analysis);
        return ok(formatBlindSpots(id, spots));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'generate_questions',
    {
      title: 'Generate research questions',
      description:
        'Generate concrete research questions from the structural gaps and blind spots of a reasoning map. ' +
        'Each question targets a specific under-connected concept pair or an under-integrated concept, so answering it is guaranteed to extend the discourse rather than repeat it. ' +
        'Use to decide what to think about next, to plan research, or to break out of circular reasoning.',
      inputSchema: { map_id: mapIdSchema.optional() },
    },
    async ({ map_id }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const map = await store.require(id);
        const analysis = analyzeGraph(map.graph);
        const spots = findBlindSpots(map.graph, analysis);
        return ok(formatResearchQuestions(id, analysis.gaps, spots));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'key_concepts',
    {
      title: 'Rank key concepts',
      description:
        'Rank the concepts of a reasoning map by betweenness centrality — how much each one bridges otherwise separate contexts. ' +
        'These are the load-bearing junctions of the argument: reframing, challenging, or removing them changes everything downstream. ' +
        'Use to identify what to steelman, what to define precisely, or where a hidden assumption might be doing outsized work.',
      inputSchema: {
        map_id: mapIdSchema.optional(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('How many concepts to return (default 15).'),
      },
    },
    async ({ map_id, limit }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const analysis = analyzeGraph((await store.require(id)).graph);
        return ok(formatConcepts(id, analysis, limit ?? 15));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'diagnose_reasoning',
    {
      title: 'Diagnose reasoning structure',
      description:
        'Diagnose the overall shape of the discourse: BIASED (one dominant perspective — echo-chamber risk), FOCUSED (one main line plus support — good for depth), DIVERSIFIED (several linked perspectives — optimal for insight), or DISPERSED (fragmented islands — breadth without integration). ' +
        'Returns the metrics behind the verdict (modularity, cluster dominance, evenness, components) and a concrete corrective strategy. ' +
        'Use as a meta-cognitive check: am I thinking about this the right way?',
      inputSchema: { map_id: mapIdSchema.optional() },
    },
    async ({ map_id }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const analysis = analyzeGraph((await store.require(id)).graph);
        const top = analysis.clusters[0];
        const lines = [
          `## Reasoning diagnosis: ${id}`,
          '',
          `**Verdict: ${analysis.structure.toUpperCase()}**`,
          '',
          analysis.structureAdvice,
          '',
          '### Metrics',
          `- Modularity: ${analysis.modularity.toFixed(3)} (biased <0.2 · focused 0.2–0.4 · diversified 0.4–0.65 · dispersed >0.65)`,
          `- Top cluster dominance: ${top ? (top.share * 100).toFixed(0) + '%' : 'n/a'}${top ? ` ("${top.label}")` : ''}`,
          `- Cluster evenness (entropy): ${analysis.evenness.toFixed(3)}`,
          `- Connected components: ${analysis.components}`,
          `- ${analysis.nodeCount} concepts / ${analysis.edgeCount} connections / ${analysis.clusters.length} clusters`,
        ];
        return ok(lines.join('\n'));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'get_map',
    {
      title: 'Export a reasoning map',
      description:
        'Export the raw structure of a reasoning map. Formats: "summary" (markdown overview), "json" (nodes and edges with weights, centrality and cluster ids — for programmatic use), "mermaid" (graph diagram of the strongest connections — renderable for humans).',
      inputSchema: {
        map_id: mapIdSchema.optional(),
        format: z.enum(['summary', 'json', 'mermaid']).optional(),
      },
    },
    async ({ map_id, format }) => {
      try {
        const id = map_id ?? DEFAULT_MAP;
        const map = await store.require(id);
        const analysis = analyzeGraph(map.graph);
        const fmt = format ?? 'summary';

        if (fmt === 'summary') return ok(formatOverview(id, analysis));

        if (fmt === 'json') {
          const nodes = analysis.topConcepts.map((info) => ({
            id: info.id,
            label: info.label,
            frequency: info.frequency,
            degree: info.degree,
            betweenness: Number(info.betweenness.toFixed(5)),
            cluster: info.community,
          }));
          const edges: { source: string; target: string; weight: number }[] = [];
          map.graph.forEachEdge((_e, attrs, source, target) => {
            edges.push({ source, target, weight: attrs.weight });
          });
          edges.sort((a, b) => b.weight - a.weight);
          return ok(
            JSON.stringify(
              {
                map_id: id,
                structure: analysis.structure,
                modularity: Number(analysis.modularity.toFixed(4)),
                clusters: analysis.clusters.map((c) => ({
                  id: c.id,
                  label: c.label,
                  size: c.size,
                  share: Number(c.share.toFixed(4)),
                })),
                nodes,
                edges,
              },
              null,
              2,
            ),
          );
        }

        // mermaid
        const topNodes = analysis.topConcepts.slice(0, 25);
        const keep = new Set(topNodes.map((n) => n.id));
        const safe = (s: string): string => s.replace(/[^\w ]/g, ' ').trim();
        const lines = ['graph TD'];
        for (const info of topNodes) {
          lines.push(`  ${info.id}["${safe(info.label)} (${info.community})"]`);
        }
        const kept: { s: string; t: string; w: number }[] = [];
        map.graph.forEachEdge((_e, attrs, source, target) => {
          if (keep.has(source) && keep.has(target)) {
            kept.push({ s: source, t: target, w: attrs.weight });
          }
        });
        kept.sort((a, b) => b.w - a.w);
        for (const edge of kept.slice(0, 60)) {
          lines.push(`  ${edge.s} --- ${edge.t}`);
        }
        return ok('```mermaid\n' + lines.join('\n') + '\n```');
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'compare_maps',
    {
      title: 'Compare two reasoning maps',
      description:
        'Compare two reasoning maps: conceptual overlap, concepts and clusters unique to each, and where one map could fill gaps in the other. ' +
        'Use to compare two perspectives on a problem, a draft against source material, your reasoning against a critique, or before/after snapshots of a line of thought.',
      inputSchema: {
        map_a: mapIdSchema.describe('First map id.'),
        map_b: mapIdSchema.describe('Second map id.'),
      },
    },
    async ({ map_a, map_b }) => {
      try {
        const a = analyzeGraph((await store.require(map_a)).graph);
        const b = analyzeGraph((await store.require(map_b)).graph);

        const idsA = new Set(a.concepts.keys());
        const idsB = new Set(b.concepts.keys());
        const shared = [...idsA].filter((x) => idsB.has(x));
        const union = new Set([...idsA, ...idsB]);
        const jaccard = union.size > 0 ? shared.length / union.size : 0;

        const uniqueTop = (
          own: typeof a,
          otherIds: Set<string>,
        ): string =>
          own.topConcepts
            .filter((c) => !otherIds.has(c.id))
            .slice(0, 8)
            .map((c) => c.label)
            .join(', ') || '(none)';

        const sharedTop =
          shared
            .map((sid) => a.concepts.get(sid)!)
            .sort((x, y) => y.betweenness - x.betweenness)
            .slice(0, 8)
            .map((c) => c.label)
            .join(', ') || '(none)';

        const lines = [
          `## Comparing "${map_a}" vs "${map_b}"`,
          '',
          `- Conceptual overlap (Jaccard): ${(jaccard * 100).toFixed(1)}% (${shared.length} shared concepts of ${union.size} total)`,
          `- "${map_a}": ${a.nodeCount} concepts, structure ${a.structure}`,
          `- "${map_b}": ${b.nodeCount} concepts, structure ${b.structure}`,
          '',
          `### Shared load-bearing concepts`,
          sharedTop,
          '',
          `### Only in "${map_a}"`,
          uniqueTop(a, idsB),
          '',
          `### Only in "${map_b}"`,
          uniqueTop(b, idsA),
          '',
          '### How to use this',
          jaccard < 0.15
            ? 'The maps barely overlap — they are talking about different things. If they are meant to address the same problem, that mismatch is itself the finding.'
            : 'Concepts unique to one map are candidate imports for the other: check whether they would fill its structural gaps (run find_gaps on each map).',
        ];
        return ok(lines.join('\n'));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'list_maps',
    {
      title: 'List reasoning maps',
      description: 'List all reasoning maps in this session with their sizes.',
      inputSchema: {},
    },
    async () => {
      try {
        const maps = await store.list();
        if (maps.length === 0) {
          return ok('No reasoning maps yet. Create one with analyze_text.');
        }
        const lines = ['## Reasoning maps', ''];
        for (const map of maps) {
          lines.push(
            `- **${map.id}** — ${map.graph.order} concepts, ${map.graph.size} connections, ${map.ingestions} ingestion(s), updated ${map.updatedAt.toISOString()}`,
          );
        }
        return ok(lines.join('\n'));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'delete_map',
    {
      title: 'Delete a reasoning map',
      description: 'Delete a reasoning map and free its memory.',
      inputSchema: { map_id: mapIdSchema },
    },
    async ({ map_id }) => {
      try {
        const existed = await store.delete(map_id);
        return ok(
          existed
            ? `Deleted map "${map_id}".`
            : `Map "${map_id}" did not exist.`,
        );
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'log_prompt',
    {
      title: "Log a user prompt into the knowledge graph",
      description:
        `Record what the user just asked about into the persistent "${KNOWLEDGE_MAP}" map — a long-term relationship graph of every topic the user brings to the AI, built up across all conversations. ` +
        'Call this once per substantive user message, passing the user\'s prompt (or a faithful paraphrase of its topic). ' +
        'Over time this reveals the user\'s recurring themes, how their interests connect, and which of their questions never got developed. ' +
        `The "${KNOWLEDGE_MAP}" map can be analyzed with all the other tools (find_gaps, diagnose_reasoning, …) and is visualized in the web UI.`,
      inputSchema: {
        prompt: z
          .string()
          .min(1)
          .describe("The user's prompt or a faithful topical paraphrase of it."),
      },
    },
    async ({ prompt }) => {
      try {
        const stats = await store.ingest(KNOWLEDGE_MAP, prompt);
        const map = await store.require(KNOWLEDGE_MAP);
        return ok(
          `Logged to "${KNOWLEDGE_MAP}" (${stats.newConcepts} new concepts). ` +
            `The knowledge graph now holds ${map.graph.order} concepts across ${map.ingestions} prompts.`,
        );
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerPrompt(
    'think-with-map',
    {
      title: 'Think with a reasoning map',
      description:
        'A workflow for reasoning about a hard problem using the reasoning-maps tools.',
      argsSchema: {
        problem: z.string().describe('The problem or question to reason about.'),
      },
    },
    ({ problem }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Reason about the following problem using the reasoning-maps tools as an external thinking scaffold:`,
              '',
              problem,
              '',
              'Workflow:',
              '1. Write out everything you currently know and believe about the problem, then feed it to analyze_text.',
              '2. Check diagnose_reasoning: if BIASED, deliberately generate opposing perspectives and add_thoughts them; if DISPERSED, write integrative connections between the islands.',
              '3. Run find_gaps and reason explicitly about each bridging prompt; add your answers with add_thoughts.',
              '4. Run detect_blind_spots and address at least the underdeveloped concepts.',
              '5. Iterate steps 2–4 until the structure is DIVERSIFIED or FOCUSED, then run generate_questions and answer the strongest question.',
              '6. Only then write your final answer, citing which gaps and blind spots changed your conclusion.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  return server;
}
