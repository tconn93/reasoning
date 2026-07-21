import { useEffect, useRef } from 'react';
import Graph from 'graphology';
import { circular } from 'graphology-layout';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import Sigma from 'sigma';
import { clusterColor, type MapDetail } from './api';

interface Props {
  detail: MapDetail;
  /** cluster id to spotlight, or null */
  focusCluster: number | null;
}

function buildGraph(detail: MapDetail): Graph {
  const graph = new Graph({ type: 'undirected' });
  const maxBetweenness = Math.max(
    1e-9,
    ...detail.nodes.map((n) => n.betweenness),
  );
  const maxFrequency = Math.max(1, ...detail.nodes.map((n) => n.frequency));

  for (const node of detail.nodes) {
    // Size blends structural importance (betweenness) with frequency.
    const importance =
      0.65 * (node.betweenness / maxBetweenness) +
      0.35 * (node.frequency / maxFrequency);
    graph.addNode(node.id, {
      label: node.label,
      size: 3 + importance * 14,
      color: clusterColor(node.cluster),
      cluster: node.cluster,
      betweenness: node.betweenness,
      frequency: node.frequency,
    });
  }
  const maxWeight = Math.max(1, ...detail.edges.map((e) => e.weight));
  for (const edge of detail.edges) {
    if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) {
      graph.mergeUndirectedEdge(edge.source, edge.target, {
        weight: edge.weight,
        size: 0.4 + (edge.weight / maxWeight) * 3,
        color: 'rgba(140,150,180,0.18)',
      });
    }
  }

  circular.assign(graph);
  if (graph.order > 1) {
    const settings = forceAtlas2.inferSettings(graph);
    forceAtlas2.assign(graph, {
      iterations: Math.min(600, 120 + graph.order * 4),
      settings: { ...settings, gravity: 1.2, scalingRatio: 6 },
    });
  }
  return graph;
}

export default function GraphView({ detail, focusCluster }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const hoveredRef = useRef<string | null>(null);
  const focusRef = useRef<number | null>(focusCluster);

  // (Re)build renderer when the map data changes.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const graph = buildGraph(detail);
    const renderer = new Sigma(graph, container, {
      renderLabels: true,
      labelRenderedSizeThreshold: 7,
      labelColor: { color: '#dfe4f5' },
      labelFont: 'Inter, system-ui, sans-serif',
      labelSize: 12,
      labelWeight: '500',
      defaultEdgeType: 'line',
      minCameraRatio: 0.05,
      maxCameraRatio: 4,
      nodeReducer: (node, data) => {
        const hovered = hoveredRef.current;
        const focus = focusRef.current;
        const out = { ...data };
        if (hovered) {
          if (node !== hovered && !graph.areNeighbors(node, hovered)) {
            out.color = 'rgba(90,96,120,0.25)';
            out.label = '';
          }
        } else if (focus !== null && data.cluster !== focus) {
          out.color = 'rgba(90,96,120,0.2)';
          out.label = '';
        }
        return out;
      },
      edgeReducer: (edge, data) => {
        const hovered = hoveredRef.current;
        const out = { ...data };
        if (hovered && !graph.extremities(edge).includes(hovered)) {
          out.hidden = true;
        }
        return out;
      },
    });

    renderer.on('enterNode', ({ node }) => {
      hoveredRef.current = node;
      renderer.refresh();
    });
    renderer.on('leaveNode', () => {
      hoveredRef.current = null;
      renderer.refresh();
    });

    sigmaRef.current = renderer;
    return () => {
      renderer.kill();
      sigmaRef.current = null;
    };
  }, [detail]);

  // Cheap refresh when only the cluster focus changes.
  useEffect(() => {
    focusRef.current = focusCluster;
    sigmaRef.current?.refresh();
  }, [focusCluster]);

  return <div ref={containerRef} className="graph-canvas" />;
}
