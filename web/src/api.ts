export interface Me {
  authEnabled: boolean;
  user: { email: string; name: string; picture?: string } | null;
  knowledgeMapId: string;
}

export interface MapSummary {
  id: string;
  concepts: number;
  connections: number;
  ingestions: number;
  createdAt: string;
  updatedAt: string;
  isKnowledge: boolean;
}

export interface ApiNode {
  id: string;
  label: string;
  frequency: number;
  degree: number;
  betweenness: number;
  cluster: number;
}

export interface ApiEdge {
  source: string;
  target: string;
  weight: number;
}

export interface ClusterSummary {
  id: number;
  label: string;
  size: number;
  share: number;
}

export interface Gap {
  a: { id: number; label: string };
  b: { id: number; label: string };
  connectivityRatio: number;
  score: number;
  bridgeA: string[];
  bridgeB: string[];
  existingBridge: { a: string; b: string; weight: number } | null;
}

export interface BlindSpots {
  underdeveloped: { label: string; frequency: number; betweenness: number }[];
  latentBridges: { label: string; communitiesTouched: number }[];
  peripheralClusters: { id: number; label: string }[];
  isolatedComponents: number;
}

export interface MapDetail {
  id: string;
  isKnowledge: boolean;
  createdAt: string;
  updatedAt: string;
  ingestions: number;
  analysis: {
    structure: 'biased' | 'focused' | 'diversified' | 'dispersed';
    advice: string;
    modularity: number;
    evenness: number;
    components: number;
    clusters: ClusterSummary[];
    gaps: Gap[];
    blindSpots: BlindSpots;
  };
  nodes: ApiNode[];
  edges: ApiEdge[];
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // non-JSON error body
    }
    throw new HttpError(res.status, message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  me: () => request<Me>('/api/me'),
  maps: () => request<MapSummary[]>('/api/maps'),
  map: (id: string) => request<MapDetail>(`/api/maps/${encodeURIComponent(id)}`),
  ingest: (id: string, text: string) =>
    request<{ ok: boolean }>(`/api/maps/${encodeURIComponent(id)}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }),
  deleteMap: (id: string) =>
    request<{ deleted: boolean }>(`/api/maps/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
};

/** Categorical palette for clusters (12 hues on dark background). */
export const CLUSTER_COLORS = [
  '#4cc9f0',
  '#f72585',
  '#90e05b',
  '#ffb703',
  '#b388eb',
  '#ff7b54',
  '#2ec4b6',
  '#e5e04b',
  '#ff5d8f',
  '#6ea8fe',
  '#c0fdfb',
  '#f4a3c0',
];

export function clusterColor(cluster: number): string {
  return CLUSTER_COLORS[cluster % CLUSTER_COLORS.length]!;
}
