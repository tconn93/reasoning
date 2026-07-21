import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  clusterColor,
  HttpError,
  type MapDetail,
  type MapSummary,
  type Me,
} from './api';
import GraphView from './GraphView';
import AnalysisPanel from './AnalysisPanel';

const POLL_MS = 5000;

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [maps, setMaps] = useState<MapSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<MapDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusCluster, setFocusCluster] = useState<number | null>(null);
  const detailRef = useRef<MapDetail | null>(null);
  detailRef.current = detail;

  const needsLogin = Boolean(me?.authEnabled && !me.user);

  const refreshMaps = useCallback(async () => {
    try {
      const list = await api.maps();
      setMaps(list);
      setError(null);
      setSelected((cur) => {
        if (cur && list.some((m) => m.id === cur)) return cur;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 401)) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  }, []);

  const refreshDetail = useCallback(async (id: string) => {
    try {
      const next = await api.map(id);
      const cur = detailRef.current;
      // Avoid re-running the force layout when nothing changed.
      if (!cur || cur.id !== next.id || cur.updatedAt !== next.updatedAt) {
        setDetail(next);
        setFocusCluster(null);
      }
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) {
        setDetail(null);
      }
    }
  }, []);

  useEffect(() => {
    api.me().then(setMe).catch(() => setMe(null));
  }, []);

  useEffect(() => {
    if (!me || needsLogin) return;
    void refreshMaps();
    const timer = setInterval(refreshMaps, POLL_MS);
    return () => clearInterval(timer);
  }, [me, needsLogin, refreshMaps]);

  useEffect(() => {
    if (!selected || needsLogin) {
      setDetail(null);
      return;
    }
    void refreshDetail(selected);
    const timer = setInterval(() => void refreshDetail(selected), POLL_MS);
    return () => clearInterval(timer);
  }, [selected, needsLogin, refreshDetail]);

  if (me?.authEnabled && !me.user) {
    return (
      <div className="login-screen">
        <div className="login-card">
          <h1>🧠 Reasoning Maps</h1>
          <p>Sign in to view the knowledge graphs your AI is building.</p>
          <a className="google-btn" href="/auth/google">
            Sign in with Google
          </a>
        </div>
      </div>
    );
  }

  const knowledge = maps.filter((m) => m.isKnowledge);
  const regular = maps.filter((m) => !m.isKnowledge);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <h1>🧠 Reasoning Maps</h1>
          <p className="tagline">what your AI is thinking, as a network</p>
        </div>

        {knowledge.length > 0 && (
          <div className="map-section">
            <h2>Knowledge graph</h2>
            {knowledge.map((m) => (
              <MapButton
                key={m.id}
                map={m}
                active={selected === m.id}
                onSelect={() => setSelected(m.id)}
              />
            ))}
          </div>
        )}

        <div className="map-section">
          <h2>Reasoning maps</h2>
          {regular.length === 0 && (
            <p className="empty-note">
              No maps yet. Ask your LLM to use <code>analyze_text</code>, or add
              text in the panel on the right.
            </p>
          )}
          {regular.map((m) => (
            <MapButton
              key={m.id}
              map={m}
              active={selected === m.id}
              onSelect={() => setSelected(m.id)}
              onDelete={async () => {
                if (confirm(`Delete map "${m.id}"?`)) {
                  await api.deleteMap(m.id);
                  await refreshMaps();
                }
              }}
            />
          ))}
        </div>

        <div className="sidebar-footer">
          {me?.user && (
            <div className="user-box">
              {me.user.picture && <img src={me.user.picture} alt="" />}
              <span title={me.user.email}>{me.user.name}</span>
              <button
                onClick={async () => {
                  await api.logout();
                  location.reload();
                }}
              >
                Sign out
              </button>
            </div>
          )}
          {error && <div className="error-note">{error}</div>}
        </div>
      </aside>

      <main className="main">
        {detail ? (
          <>
            <header className="map-header">
              <div>
                <span className="map-title">{detail.id}</span>
                <span className={`structure-badge ${detail.analysis.structure}`}>
                  {detail.analysis.structure}
                </span>
              </div>
              <div className="map-meta">
                {detail.nodes.length} concepts · {detail.edges.length} links ·{' '}
                {detail.analysis.clusters.length} clusters · modularity{' '}
                {detail.analysis.modularity.toFixed(2)}
              </div>
            </header>
            <GraphView detail={detail} focusCluster={focusCluster} />
            <div className="legend">
              {detail.analysis.clusters.slice(0, 8).map((c) => (
                <button
                  key={c.id}
                  className={`legend-item ${focusCluster === c.id ? 'active' : ''}`}
                  onClick={() =>
                    setFocusCluster(focusCluster === c.id ? null : c.id)
                  }
                >
                  <i style={{ background: clusterColor(c.id) }} />
                  {c.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="placeholder">
            <h2>No map selected</h2>
            <p>
              Connect the MCP server to your LLM and analyze some text, or use
              the “Add text” box to try it by hand.
            </p>
          </div>
        )}
      </main>

      <AnalysisPanel
        detail={detail}
        selected={selected}
        onIngested={async () => {
          await refreshMaps();
          if (selected) await refreshDetail(selected);
        }}
      />
    </div>
  );
}

function MapButton({
  map,
  active,
  onSelect,
  onDelete,
}: {
  map: MapSummary;
  active: boolean;
  onSelect: () => void;
  onDelete?: () => void;
}) {
  return (
    <div className={`map-item ${active ? 'active' : ''}`}>
      <button className="map-select" onClick={onSelect}>
        <span className="map-name">
          {map.isKnowledge ? '✦ ' : ''}
          {map.id}
        </span>
        <span className="map-stats">
          {map.concepts} concepts · {map.connections} links
        </span>
      </button>
      {onDelete && (
        <button className="map-delete" title="Delete map" onClick={onDelete}>
          ×
        </button>
      )}
    </div>
  );
}
