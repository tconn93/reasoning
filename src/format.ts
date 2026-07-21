import type {
  Analysis,
  BlindSpots,
  Cluster,
  ConceptInfo,
  StructuralGap,
} from './graph/analysis.js';

const pct = (x: number): string => (x * 100).toFixed(0) + '%';
const num = (x: number): string => x.toFixed(3);

function conceptLine(info: ConceptInfo): string {
  return `**${info.label}** (freq ${info.frequency}, betweenness ${num(info.betweenness)})`;
}

function conceptNames(infos: ConceptInfo[], max = 4): string {
  return infos
    .slice(0, max)
    .map((i) => i.label)
    .join(', ');
}

export function formatClusterSummary(cluster: Cluster): string {
  const top = conceptNames(cluster.concepts, 6);
  return `- **Cluster ${cluster.id}: ${cluster.label}** — ${pct(cluster.share)} of discourse, ${cluster.size} concepts: ${top}`;
}

export function formatOverview(
  mapId: string,
  analysis: Analysis,
  header?: string,
): string {
  const lines: string[] = [];
  if (header) lines.push(header, '');

  lines.push(`## Reasoning map: ${mapId}`);
  lines.push(
    `${analysis.nodeCount} concepts, ${analysis.edgeCount} connections, ${analysis.clusters.length} topical clusters, modularity ${num(analysis.modularity)}.`,
  );
  lines.push('');
  lines.push(
    `**Discourse structure: ${analysis.structure.toUpperCase()}.** ${analysis.structureAdvice}`,
  );
  lines.push('');

  if (analysis.clusters.length > 0) {
    lines.push('### Topical clusters');
    for (const cluster of analysis.clusters.slice(0, 8)) {
      lines.push(formatClusterSummary(cluster));
    }
    const remaining = analysis.clusters.length - 8;
    if (remaining > 0) lines.push(`- …and ${remaining} smaller clusters`);
    lines.push('');
  }

  if (analysis.topConcepts.length > 0) {
    lines.push('### Most influential concepts (bridges between contexts)');
    for (const info of analysis.topConcepts.slice(0, 8)) {
      lines.push(`- ${conceptLine(info)} — cluster ${info.community}`);
    }
    lines.push('');
  }

  if (analysis.gaps.length > 0) {
    const gap = analysis.gaps[0]!;
    lines.push('### Biggest structural gap');
    lines.push(
      `Clusters **${gap.clusterA.label}** and **${gap.clusterB.label}** are under-connected ` +
        `(connectivity ${num(gap.connectivityRatio)} of expected). ` +
        `Bridging them is the highest-value direction for new insight. ` +
        `Use find_gaps for all gaps and bridging prompts.`,
    );
    lines.push('');
  }

  return lines.join('\n');
}

const QUESTION_TEMPLATES: ((a: string, b: string) => string)[] = [
  (a, b) => `What mechanism could causally connect ${a} and ${b}?`,
  (a, b) => `If ${a} changed significantly, how would ${b} be affected?`,
  (a, b) => `What shared assumption underlies both ${a} and ${b}?`,
  (a, b) => `What concept, if introduced, would link ${a} with ${b}?`,
  (a, b) => `In what scenario would ${a} and ${b} come into conflict?`,
];

export function formatGaps(mapId: string, gaps: StructuralGap[]): string {
  if (gaps.length === 0) {
    return (
      `## Structural gaps: ${mapId}\n\n` +
      'No significant structural gaps found — either the map is too small ' +
      '(fewer than two developed clusters) or the clusters are already well connected. ' +
      'Add more content with add_thoughts, then retry.'
    );
  }

  const lines: string[] = [`## Structural gaps: ${mapId}`, ''];
  lines.push(
    'These cluster pairs are far less connected than network structure predicts. ' +
      'Per structural-holes theory, bridging them is where novel ideas live. ' +
      'For each gap: reason explicitly about how the two concept groups relate.',
    '',
  );

  gaps.forEach((gap, idx) => {
    lines.push(
      `### Gap ${idx + 1}: "${gap.clusterA.label}" × "${gap.clusterB.label}"`,
    );
    lines.push(
      `Connectivity: ${num(gap.connectivityRatio)} of expected (gap score ${num(gap.score)})`,
    );
    lines.push(`- Side A concepts: ${conceptNames(gap.bridgeCandidatesA)}`);
    lines.push(`- Side B concepts: ${conceptNames(gap.bridgeCandidatesB)}`);
    if (gap.existingBridge) {
      lines.push(
        `- Weak existing link: ${gap.existingBridge.a} ↔ ${gap.existingBridge.b} — strengthen or challenge it`,
      );
    }
    const a = gap.bridgeCandidatesA[0]?.label ?? gap.clusterA.label;
    const b = gap.bridgeCandidatesB[0]?.label ?? gap.clusterB.label;
    const template = QUESTION_TEMPLATES[idx % QUESTION_TEMPLATES.length]!;
    lines.push(`- Bridging prompt: ${template(a, b)}`);
    lines.push('');
  });

  return lines.join('\n');
}

export function formatResearchQuestions(
  mapId: string,
  gaps: StructuralGap[],
  blindSpots: BlindSpots,
): string {
  const lines: string[] = [`## Research questions: ${mapId}`, ''];
  const questions: string[] = [];

  gaps.forEach((gap, gapIdx) => {
    const aList = gap.bridgeCandidatesA.slice(0, 2);
    const bList = gap.bridgeCandidatesB.slice(0, 2);
    aList.forEach((ca, i) => {
      bList.forEach((cb, j) => {
        const template =
          QUESTION_TEMPLATES[(gapIdx + i + j) % QUESTION_TEMPLATES.length]!;
        questions.push(template(ca.label, cb.label));
      });
    });
  });

  for (const info of blindSpots.underdeveloped.slice(0, 3)) {
    questions.push(
      `"${info.label}" is mentioned often (${info.frequency}×) but poorly integrated — what is its actual role in the argument?`,
    );
  }
  for (const bridge of blindSpots.latentBridges.slice(0, 3)) {
    questions.push(
      `"${bridge.concept.label}" already touches ${bridge.communitiesTouched} different clusters — could it be a unifying frame for the whole topic?`,
    );
  }

  if (questions.length === 0) {
    lines.push(
      'Not enough structure to generate questions yet. Add more content with add_thoughts, then retry.',
    );
  } else {
    lines.push(
      'Questions generated from structural gaps and blind spots in the reasoning map. ' +
        'Answering any of them will materially extend the current thinking:',
      '',
    );
    questions.slice(0, 12).forEach((q, i) => lines.push(`${i + 1}. ${q}`));
  }

  return lines.join('\n');
}

export function formatBlindSpots(mapId: string, spots: BlindSpots): string {
  const lines: string[] = [`## Blind spots: ${mapId}`, ''];
  let any = false;

  if (spots.underdeveloped.length > 0) {
    any = true;
    lines.push('### Underdeveloped concepts (mentioned often, weakly integrated)');
    lines.push(
      'These recur in the text but sit on the periphery of the graph — the reasoning names them without connecting them:',
    );
    for (const info of spots.underdeveloped) {
      lines.push(`- ${conceptLine(info)}`);
    }
    lines.push('');
  }

  if (spots.latentBridges.length > 0) {
    any = true;
    lines.push('### Latent bridges (rare concepts touching many clusters)');
    lines.push(
      'Low-frequency concepts already linked to 3+ clusters. Developing them can unify the discourse:',
    );
    for (const bridge of spots.latentBridges) {
      lines.push(
        `- **${bridge.concept.label}** — touches ${bridge.communitiesTouched} clusters, freq ${bridge.concept.frequency}`,
      );
    }
    lines.push('');
  }

  if (spots.peripheralClusters.length > 0) {
    any = true;
    lines.push('### Peripheral clusters (started but not developed)');
    for (const cluster of spots.peripheralClusters) {
      lines.push(formatClusterSummary(cluster));
    }
    lines.push('');
  }

  if (spots.isolatedComponents > 0) {
    any = true;
    lines.push(
      `### Disconnected islands: ${spots.isolatedComponents} component(s) have no connection to the main discourse. Either integrate or consciously discard them.`,
    );
    lines.push('');
  }

  if (!any) {
    lines.push(
      'No notable blind spots detected. The map may be too small for percentile analysis (needs ~5+ concepts), or the discourse is evenly integrated.',
    );
  }

  return lines.join('\n');
}

export function formatConcepts(mapId: string, analysis: Analysis, limit: number): string {
  const lines: string[] = [`## Key concepts: ${mapId}`, ''];
  if (analysis.topConcepts.length === 0) {
    lines.push('The map is empty.');
    return lines.join('\n');
  }
  lines.push(
    'Ranked by betweenness centrality — how much each concept bridges otherwise separate contexts. ' +
      'High-betweenness concepts are the load-bearing junctions of the reasoning; ' +
      'reframing or challenging them changes the whole argument.',
    '',
  );
  for (const info of analysis.topConcepts.slice(0, limit)) {
    lines.push(
      `- ${conceptLine(info)} — degree ${info.degree}, cluster ${info.community}`,
    );
  }
  return lines.join('\n');
}
