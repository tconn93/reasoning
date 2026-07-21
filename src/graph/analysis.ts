import louvain from 'graphology-communities-louvain';
import betweennessCentrality from 'graphology-metrics/centrality/betweenness.js';
import { connectedComponents } from 'graphology-components';
import type { ConceptGraph } from './builder.js';

export interface ConceptInfo {
  id: string;
  label: string;
  frequency: number;
  degree: number;
  betweenness: number;
  community: number;
}

export interface Cluster {
  id: number;
  /** short human label made of its most central concepts */
  label: string;
  size: number;
  /** share of total concept occurrences captured by this cluster */
  share: number;
  concepts: ConceptInfo[];
}

export type DiscourseStructure =
  | 'biased'
  | 'focused'
  | 'diversified'
  | 'dispersed';

export interface StructuralGap {
  clusterA: Cluster;
  clusterB: Cluster;
  /** actual/expected inter-cluster weight; < 1 means under-connected */
  connectivityRatio: number;
  score: number;
  bridgeCandidatesA: ConceptInfo[];
  bridgeCandidatesB: ConceptInfo[];
  /** strongest existing link between the two clusters, if any */
  existingBridge?: { a: string; b: string; weight: number };
}

export interface Analysis {
  nodeCount: number;
  edgeCount: number;
  totalFrequency: number;
  modularity: number;
  /** normalized entropy of cluster-share distribution (0..1) */
  evenness: number;
  structure: DiscourseStructure;
  structureAdvice: string;
  clusters: Cluster[];
  topConcepts: ConceptInfo[];
  gaps: StructuralGap[];
  components: number;
  concepts: Map<string, ConceptInfo>;
}

/** Deterministic RNG so Louvain gives stable communities per graph state. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STRUCTURE_ADVICE: Record<DiscourseStructure, string> = {
  biased:
    'The reasoning revolves around one dominant cluster. Risk: echo-chamber logic and unexamined assumptions. Deliberately develop alternative perspectives, steelman opposing views, or import concepts from adjacent fields.',
  focused:
    'The reasoning is coherent with one main line of thought and some supporting themes. Good for deep argumentation. To avoid tunnel vision, periodically test the main thesis against the smaller clusters and check the structural gaps.',
  diversified:
    'The reasoning spans several well-developed, interlinked perspectives — the optimal state for insight generation. Exploit it: bridge the structural gaps between clusters to produce novel connections.',
  dispersed:
    'The reasoning is fragmented into weakly connected islands. Breadth without integration. Choose the most promising clusters and explicitly connect them: find shared assumptions, causal links, or higher-level abstractions that unify them.',
};

export function analyzeGraph(graph: ConceptGraph): Analysis {
  const nodeCount = graph.order;
  const edgeCount = graph.size;

  const concepts = new Map<string, ConceptInfo>();
  let totalFrequency = 0;

  if (nodeCount === 0) {
    return {
      nodeCount: 0,
      edgeCount: 0,
      totalFrequency: 0,
      modularity: 0,
      evenness: 0,
      structure: 'dispersed',
      structureAdvice:
        'The map is empty. Add text with analyze_text or add_thoughts first.',
      clusters: [],
      topConcepts: [],
      gaps: [],
      components: 0,
      concepts,
    };
  }

  // Centrality (unweighted betweenness: co-occurrence weights are strengths,
  // not distances, so shortest-path weighting would invert their meaning).
  const betweenness: Record<string, number> =
    nodeCount > 2
      ? betweennessCentrality(graph, { getEdgeWeight: null, normalized: true })
      : {};

  // Community detection (deterministic via seeded rng).
  let communities: Record<string, number> = {};
  let modularity = 0;
  if (edgeCount > 0) {
    const detailed = louvain.detailed(graph, {
      getEdgeWeight: 'weight',
      rng: mulberry32(0xc0ffee),
    });
    communities = detailed.communities;
    modularity = detailed.modularity;
  } else {
    graph.forEachNode((node) => {
      communities[node] = 0;
    });
  }

  graph.forEachNode((node, attrs) => {
    totalFrequency += attrs.weight;
    concepts.set(node, {
      id: node,
      label: attrs.label,
      frequency: attrs.weight,
      degree: graph.degree(node),
      betweenness: betweenness[node] ?? 0,
      community: communities[node] ?? 0,
    });
  });

  // Build clusters.
  const byCommunity = new Map<number, ConceptInfo[]>();
  for (const info of concepts.values()) {
    let list = byCommunity.get(info.community);
    if (!list) {
      list = [];
      byCommunity.set(info.community, list);
    }
    list.push(info);
  }

  const clusters: Cluster[] = [...byCommunity.entries()]
    .map(([id, members]) => {
      members.sort(
        (a, b) => b.betweenness - a.betweenness || b.frequency - a.frequency,
      );
      const freq = members.reduce((s, m) => s + m.frequency, 0);
      return {
        id,
        label: members
          .slice(0, 3)
          .map((m) => m.label)
          .join(' / '),
        size: members.length,
        share: totalFrequency > 0 ? freq / totalFrequency : 0,
        concepts: members,
      };
    })
    .sort((a, b) => b.share - a.share);

  // Renumber clusters by rank for stable, readable ids.
  clusters.forEach((cluster, rank) => {
    for (const member of cluster.concepts) member.community = rank;
    cluster.id = rank;
  });

  const topConcepts = [...concepts.values()].sort(
    (a, b) => b.betweenness - a.betweenness || b.frequency - a.frequency,
  );

  // Evenness: normalized entropy of cluster shares.
  const activeShares = clusters.map((c) => c.share).filter((s) => s > 0);
  let evenness = 0;
  if (activeShares.length > 1) {
    const h = -activeShares.reduce((s, p) => s + p * Math.log(p), 0);
    evenness = h / Math.log(activeShares.length);
  }

  const components = connectedComponents(graph).length;

  const structure = classifyStructure(
    modularity,
    clusters,
    components,
    nodeCount,
  );

  const gaps = findStructuralGaps(graph, clusters);

  return {
    nodeCount,
    edgeCount,
    totalFrequency,
    modularity,
    evenness,
    structure,
    structureAdvice: STRUCTURE_ADVICE[structure],
    clusters,
    topConcepts,
    gaps,
    components,
    concepts,
  };
}

/**
 * InfraNodus-style discourse classification from modularity and the
 * dominance of the top cluster.
 */
function classifyStructure(
  modularity: number,
  clusters: Cluster[],
  components: number,
  nodeCount: number,
): DiscourseStructure {
  const topShare = clusters[0]?.share ?? 0;
  const fragmented = components > Math.max(2, nodeCount * 0.15);
  if (modularity > 0.65 || fragmented) return 'dispersed';
  if (modularity < 0.2 || topShare > 0.55) return 'biased';
  if (modularity < 0.4) return 'focused';
  return 'diversified';
}

/**
 * Find pairs of important clusters that are connected far less than a
 * configuration null-model expects. These "structural gaps" are where new
 * ideas are most likely to be found (per InfraNodus / Burt's structural
 * holes theory).
 */
export function findStructuralGaps(
  graph: ConceptGraph,
  clusters: Cluster[],
  maxGaps = 5,
): StructuralGap[] {
  const eligible = clusters.filter((c) => c.size >= 3).slice(0, 8);
  if (eligible.length < 2) return [];

  const communityOf = new Map<string, number>();
  for (const cluster of eligible) {
    for (const member of cluster.concepts) communityOf.set(member.id, cluster.id);
  }

  // Weighted volume per cluster and total weight for the null model.
  const volume = new Map<number, number>();
  let totalWeight = 0;
  const interWeight = new Map<string, number>();
  const strongestEdge = new Map<
    string,
    { a: string; b: string; weight: number }
  >();

  graph.forEachEdge((_edge, attrs, source, target) => {
    totalWeight += attrs.weight;
    const ca = communityOf.get(source);
    const cb = communityOf.get(target);
    if (ca !== undefined) volume.set(ca, (volume.get(ca) ?? 0) + attrs.weight);
    if (cb !== undefined) volume.set(cb, (volume.get(cb) ?? 0) + attrs.weight);
    if (ca !== undefined && cb !== undefined && ca !== cb) {
      const key = pairKey(ca, cb);
      interWeight.set(key, (interWeight.get(key) ?? 0) + attrs.weight);
      const strongest = strongestEdge.get(key);
      if (!strongest || attrs.weight > strongest.weight) {
        strongestEdge.set(key, {
          a: graph.getNodeAttribute(source, 'label'),
          b: graph.getNodeAttribute(target, 'label'),
          weight: attrs.weight,
        });
      }
    }
  });

  if (totalWeight === 0) return [];

  const gaps: StructuralGap[] = [];
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const a = eligible[i]!;
      const b = eligible[j]!;
      const key = pairKey(a.id, b.id);
      const actual = interWeight.get(key) ?? 0;
      const expected =
        ((volume.get(a.id) ?? 0) * (volume.get(b.id) ?? 0)) / (2 * totalWeight);
      const ratio = expected > 0 ? actual / expected : 0;
      // Importance-weighted under-connectivity.
      const score = Math.sqrt(a.share * b.share) * Math.max(0, 1 - ratio);
      if (score <= 0) continue;
      gaps.push({
        clusterA: a,
        clusterB: b,
        connectivityRatio: ratio,
        score,
        bridgeCandidatesA: a.concepts.slice(0, 4),
        bridgeCandidatesB: b.concepts.slice(0, 4),
        existingBridge: strongestEdge.get(key),
      });
    }
  }

  return gaps.sort((a, b) => b.score - a.score).slice(0, maxGaps);
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export interface BlindSpots {
  /** frequently mentioned but structurally peripheral concepts */
  underdeveloped: ConceptInfo[];
  /** low-frequency concepts already touching many clusters — latent bridges */
  latentBridges: { concept: ConceptInfo; communitiesTouched: number }[];
  /** small clusters that are weakly integrated */
  peripheralClusters: Cluster[];
  /** number of disconnected islands beyond the main component */
  isolatedComponents: number;
}

export function findBlindSpots(
  graph: ConceptGraph,
  analysis: Analysis,
): BlindSpots {
  const infos = [...analysis.concepts.values()];
  const n = infos.length;

  const underdeveloped: ConceptInfo[] = [];
  const latentBridges: { concept: ConceptInfo; communitiesTouched: number }[] =
    [];

  if (n >= 5) {
    const byFreq = [...infos].sort((a, b) => b.frequency - a.frequency);
    const freqP75 = byFreq[Math.floor(n * 0.25)]!.frequency;
    const byBetween = [...infos].sort((a, b) => a.betweenness - b.betweenness);
    const betweenP40 = byBetween[Math.floor(n * 0.4)]!.betweenness;

    for (const info of infos) {
      if (
        info.frequency >= Math.max(2, freqP75) &&
        info.betweenness <= betweenP40
      ) {
        underdeveloped.push(info);
      }
    }
    underdeveloped.sort((a, b) => b.frequency - a.frequency);

    const medianFreq = byFreq[Math.floor(n / 2)]!.frequency;
    for (const info of infos) {
      if (info.frequency > medianFreq) continue;
      const touched = new Set<number>();
      graph.forEachNeighbor(info.id, (neighbor) => {
        const neighborInfo = analysis.concepts.get(neighbor);
        if (neighborInfo) touched.add(neighborInfo.community);
      });
      if (touched.size >= 3) {
        latentBridges.push({ concept: info, communitiesTouched: touched.size });
      }
    }
    latentBridges.sort(
      (a, b) =>
        b.communitiesTouched - a.communitiesTouched ||
        b.concept.betweenness - a.concept.betweenness,
    );
  }

  const peripheralClusters = analysis.clusters.filter(
    (c) => c.share > 0 && c.share < 0.06 && c.size >= 2,
  );

  return {
    underdeveloped: underdeveloped.slice(0, 8),
    latentBridges: latentBridges.slice(0, 8),
    peripheralClusters: peripheralClusters.slice(0, 5),
    isolatedComponents: Math.max(0, analysis.components - 1),
  };
}
