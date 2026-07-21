import express, { type Router } from 'express';
import { analyzeGraph, findBlindSpots } from '../graph/analysis.js';
import { KNOWLEDGE_MAP, type MapStore } from '../store.js';
import type { AuthContext } from './auth.js';

/** JSON REST API consumed by the web UI. */
export function createApiRouter(store: MapStore, auth: AuthContext): Router {
  const router = express.Router();

  // Identity/config endpoint — reachable without auth so the UI can decide
  // whether to show the sign-in screen.
  router.get('/api/me', (req, res) => {
    res.json({
      authEnabled: auth.enabled,
      user: auth.userFrom(req) ?? null,
      knowledgeMapId: KNOWLEDGE_MAP,
    });
  });

  router.use('/api', auth.requireAuth);

  router.get('/api/maps', async (_req, res) => {
    res.json(
      (await store.list()).map((map) => ({
        id: map.id,
        concepts: map.graph.order,
        connections: map.graph.size,
        ingestions: map.ingestions,
        createdAt: map.createdAt.toISOString(),
        updatedAt: map.updatedAt.toISOString(),
        isKnowledge: map.id === KNOWLEDGE_MAP,
      })),
    );
  });

  router.get('/api/maps/:id', async (req, res) => {
    const map = await store.get(req.params.id);
    if (!map) {
      res.status(404).json({ error: `no map named "${req.params.id}"` });
      return;
    }
    const analysis = analyzeGraph(map.graph);
    const blindSpots = findBlindSpots(map.graph, analysis);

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

    res.json({
      id: map.id,
      isKnowledge: map.id === KNOWLEDGE_MAP,
      createdAt: map.createdAt.toISOString(),
      updatedAt: map.updatedAt.toISOString(),
      ingestions: map.ingestions,
      analysis: {
        structure: analysis.structure,
        advice: analysis.structureAdvice,
        modularity: Number(analysis.modularity.toFixed(4)),
        evenness: Number(analysis.evenness.toFixed(4)),
        components: analysis.components,
        clusters: analysis.clusters.map((c) => ({
          id: c.id,
          label: c.label,
          size: c.size,
          share: Number(c.share.toFixed(4)),
        })),
        gaps: analysis.gaps.map((gap) => ({
          a: { id: gap.clusterA.id, label: gap.clusterA.label },
          b: { id: gap.clusterB.id, label: gap.clusterB.label },
          connectivityRatio: Number(gap.connectivityRatio.toFixed(4)),
          score: Number(gap.score.toFixed(4)),
          bridgeA: gap.bridgeCandidatesA.map((c) => c.label),
          bridgeB: gap.bridgeCandidatesB.map((c) => c.label),
          existingBridge: gap.existingBridge ?? null,
        })),
        blindSpots: {
          underdeveloped: blindSpots.underdeveloped.map((c) => ({
            label: c.label,
            frequency: c.frequency,
            betweenness: Number(c.betweenness.toFixed(5)),
          })),
          latentBridges: blindSpots.latentBridges.map((b) => ({
            label: b.concept.label,
            communitiesTouched: b.communitiesTouched,
          })),
          peripheralClusters: blindSpots.peripheralClusters.map((c) => ({
            id: c.id,
            label: c.label,
          })),
          isolatedComponents: blindSpots.isolatedComponents,
        },
      },
      nodes,
      edges,
    });
  });

  router.post('/api/maps/:id/ingest', async (req, res) => {
    const text = (req.body as { text?: unknown })?.text;
    if (typeof text !== 'string' || text.trim().length === 0) {
      res.status(400).json({ error: 'body must be { "text": "…" }' });
      return;
    }
    try {
      const stats = await store.ingest(req.params.id, text);
      res.json({ ok: true, ...stats });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  router.delete('/api/maps/:id', async (req, res) => {
    res.json({ deleted: await store.delete(req.params.id) });
  });

  return router;
}
