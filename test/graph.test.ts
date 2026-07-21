import { describe, expect, it } from 'vitest';
import { createConceptGraph, ingestText } from '../src/graph/builder.js';
import { analyzeGraph, findBlindSpots } from '../src/graph/analysis.js';
import { stem } from '../src/text/stem.js';

// Two clearly separated topics with a single weak link through "model".
const TWO_TOPIC_TEXT = `
Climate science studies temperature trends. Temperature data shows warming climate.
Climate models predict temperature rise. Warming trends alarm climate scientists.
Scientists measure temperature carefully. Climate warming accelerates yearly.

Financial markets trade complex derivatives. Derivatives pricing uses market volatility.
Market traders hedge derivative positions. Volatility affects market pricing daily.
Traders analyze market volatility patterns. Derivative markets require careful pricing.

The model connects climate and markets.
`;

describe('ingestText', () => {
  it('builds weighted co-occurrence edges within a window', () => {
    const graph = createConceptGraph();
    ingestText(graph, 'Alpha beta gamma delta.');
    const a = stem('alpha');
    const b = stem('beta');
    const d = stem('delta');
    expect(graph.hasEdge(a, b)).toBe(true);
    // adjacent pair weighted 3, distance-3 pair weighted 1
    expect(graph.getEdgeAttribute(a, b, 'weight')).toBe(3);
    expect(graph.getEdgeAttribute(a, d, 'weight')).toBe(1);
  });

  it('accumulates weights across repeated ingestion', () => {
    const graph = createConceptGraph();
    ingestText(graph, 'Alpha beta.');
    ingestText(graph, 'Alpha beta.');
    expect(graph.getEdgeAttribute(stem('alpha'), stem('beta'), 'weight')).toBe(6);
    expect(graph.getNodeAttribute(stem('alpha'), 'weight')).toBe(2);
  });

  it('does not link concepts across sentences', () => {
    const graph = createConceptGraph();
    ingestText(graph, 'Alpha beta. Gamma delta.');
    expect(graph.hasEdge(stem('beta'), stem('gamma'))).toBe(false);
  });
});

describe('analyzeGraph', () => {
  it('handles an empty graph', () => {
    const analysis = analyzeGraph(createConceptGraph());
    expect(analysis.nodeCount).toBe(0);
    expect(analysis.clusters).toHaveLength(0);
  });

  it('detects the two topical clusters', () => {
    const graph = createConceptGraph();
    ingestText(graph, TWO_TOPIC_TEXT);
    const analysis = analyzeGraph(graph);

    expect(analysis.clusters.length).toBeGreaterThanOrEqual(2);
    const communityOf = (word: string) =>
      analysis.concepts.get(stem(word))!.community;
    expect(communityOf('climate')).toBe(communityOf('temperature'));
    expect(communityOf('market')).toBe(communityOf('derivatives'));
    expect(communityOf('climate')).not.toBe(communityOf('market'));
  });

  it('ranks the deliberate bridge concept "model" as a top bridge', () => {
    const graph = createConceptGraph();
    ingestText(graph, TWO_TOPIC_TEXT);
    const analysis = analyzeGraph(graph);
    const top5 = analysis.topConcepts.slice(0, 5).map((c) => c.id);
    expect(top5).toContain(stem('model'));
  });

  it('finds a structural gap between weakly connected clusters', () => {
    const graph = createConceptGraph();
    ingestText(graph, TWO_TOPIC_TEXT);
    const analysis = analyzeGraph(graph);
    expect(analysis.gaps.length).toBeGreaterThan(0);
    const gap = analysis.gaps[0]!;
    expect(gap.connectivityRatio).toBeLessThan(1);
    expect(gap.bridgeCandidatesA.length).toBeGreaterThan(0);
    expect(gap.bridgeCandidatesB.length).toBeGreaterThan(0);
  });

  it('classifies a single-topic text as biased or focused', () => {
    const graph = createConceptGraph();
    ingestText(
      graph,
      'Climate warming rises. Warming climate rises. Climate rises warming. Rising climate warms.',
    );
    const analysis = analyzeGraph(graph);
    expect(['biased', 'focused']).toContain(analysis.structure);
  });

  it('is deterministic across runs', () => {
    const g1 = createConceptGraph();
    const g2 = createConceptGraph();
    ingestText(g1, TWO_TOPIC_TEXT);
    ingestText(g2, TWO_TOPIC_TEXT);
    const a1 = analyzeGraph(g1);
    const a2 = analyzeGraph(g2);
    expect(a1.modularity).toBe(a2.modularity);
    expect(a1.clusters.map((c) => c.label)).toEqual(
      a2.clusters.map((c) => c.label),
    );
  });
});

describe('findBlindSpots', () => {
  it('returns empty results for tiny graphs without crashing', () => {
    const graph = createConceptGraph();
    ingestText(graph, 'Alpha beta.');
    const analysis = analyzeGraph(graph);
    const spots = findBlindSpots(graph, analysis);
    expect(spots.underdeveloped).toEqual([]);
  });

  it('counts isolated components', () => {
    const graph = createConceptGraph();
    ingestText(graph, 'Alpha beta gamma. Delta epsilon zeta.');
    const analysis = analyzeGraph(graph);
    const spots = findBlindSpots(graph, analysis);
    expect(spots.isolatedComponents).toBe(1);
  });
});
