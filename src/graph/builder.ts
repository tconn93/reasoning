import Graph from 'graphology';
import { tokenize } from '../text/tokenize.js';

export interface NodeAttributes {
  label: string;
  /** occurrence frequency */
  weight: number;
  /** example sentence snippets where the concept appears (max 3) */
  contexts: string[];
}

export interface EdgeAttributes {
  weight: number;
}

export type ConceptGraph = Graph<NodeAttributes, EdgeAttributes>;

export function createConceptGraph(): ConceptGraph {
  return new Graph<NodeAttributes, EdgeAttributes>({ type: 'undirected' });
}

const WINDOW = 4; // co-occurrence window: pairs up to 3 concept-positions apart
const MAX_CONTEXTS = 3;
const MAX_SNIPPET = 180;

function snippet(text: string): string {
  return text.length <= MAX_SNIPPET ? text : text.slice(0, MAX_SNIPPET - 1) + '…';
}

/**
 * Ingest text into a concept co-occurrence graph (InfraNodus-style):
 * concepts within a sliding window of 4 inside each sentence are linked,
 * with closer pairs weighted higher (3 for adjacent, 2, then 1).
 * Repeated ingestion accumulates weights, so a map can grow incrementally.
 *
 * @returns statistics about what this ingestion added
 */
export function ingestText(
  graph: ConceptGraph,
  text: string,
): { sentences: number; statements: number; newConcepts: number; occurrences: number } {
  const { sentences } = tokenize(text);
  let newConcepts = 0;
  let occurrences = 0;
  const seenStatements = new Set<number>();

  for (const sentence of sentences) {
    seenStatements.add(sentence.statement);
    const { concepts } = sentence;

    for (const concept of concepts) {
      occurrences += 1;
      if (graph.hasNode(concept.id)) {
        graph.updateNodeAttribute(concept.id, 'weight', (w) => (w ?? 0) + 1);
        const contexts = graph.getNodeAttribute(concept.id, 'contexts');
        if (contexts.length < MAX_CONTEXTS && !contexts.includes(snippet(sentence.text))) {
          contexts.push(snippet(sentence.text));
        }
      } else {
        graph.addNode(concept.id, {
          label: concept.label,
          weight: 1,
          contexts: [snippet(sentence.text)],
        });
        newConcepts += 1;
      }
    }

    for (let i = 0; i < concepts.length; i++) {
      for (let j = i + 1; j < concepts.length && j - i < WINDOW; j++) {
        const a = concepts[i]!;
        const b = concepts[j]!;
        if (a.id === b.id) continue;
        const w = WINDOW - (j - i); // 3, 2, 1
        graph.updateUndirectedEdgeWithKey(
          edgeKey(a.id, b.id),
          a.id,
          b.id,
          (attrs) => ({ weight: (attrs.weight ?? 0) + w }),
        );
      }
    }
  }

  return {
    sentences: sentences.length,
    statements: seenStatements.size,
    newConcepts,
    occurrences,
  };
}

function edgeKey(a: string, b: string): string {
  return a < b ? a + '|' + b : b + '|' + a;
}
