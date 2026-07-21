import { useState } from 'react';
import { api, clusterColor, type MapDetail } from './api';

interface Props {
  detail: MapDetail | null;
  selected: string | null;
  onIngested: () => Promise<void>;
}

export default function AnalysisPanel({ detail, selected, onIngested }: Props) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const submit = async () => {
    const mapId = target.trim() || selected || 'session';
    if (!text.trim()) return;
    setBusy(true);
    setNote(null);
    try {
      await api.ingest(mapId, text);
      setText('');
      setNote(`Added to "${mapId}"`);
      await onIngested();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="panel">
      {detail && (
        <>
          <section>
            <h2>Diagnosis</h2>
            <p className="advice">{detail.analysis.advice}</p>
            <dl className="metrics">
              <div>
                <dt>modularity</dt>
                <dd>{detail.analysis.modularity.toFixed(3)}</dd>
              </div>
              <div>
                <dt>evenness</dt>
                <dd>{detail.analysis.evenness.toFixed(3)}</dd>
              </div>
              <div>
                <dt>components</dt>
                <dd>{detail.analysis.components}</dd>
              </div>
              <div>
                <dt>ingestions</dt>
                <dd>{detail.ingestions}</dd>
              </div>
            </dl>
          </section>

          {detail.analysis.gaps.length > 0 && (
            <section>
              <h2>Structural gaps</h2>
              <p className="hint">
                Under-connected cluster pairs — bridge them for new insight.
              </p>
              {detail.analysis.gaps.map((gap, i) => (
                <div className="gap" key={i}>
                  <div className="gap-title">
                    <i style={{ background: clusterColor(gap.a.id) }} />
                    {gap.a.label}
                    <span className="gap-x">×</span>
                    <i style={{ background: clusterColor(gap.b.id) }} />
                    {gap.b.label}
                  </div>
                  <div className="gap-detail">
                    connectivity {(gap.connectivityRatio * 100).toFixed(0)}% of
                    expected
                  </div>
                  <div className="gap-bridges">
                    {gap.bridgeA.slice(0, 2).join(', ')} ↔{' '}
                    {gap.bridgeB.slice(0, 2).join(', ')}
                  </div>
                </div>
              ))}
            </section>
          )}

          <BlindSpotsSection detail={detail} />
        </>
      )}

      <section>
        <h2>Add text</h2>
        <p className="hint">
          Feed the map by hand — same pipeline the LLM uses.
        </p>
        <input
          placeholder={`map id (default: ${selected ?? 'session'})`}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <textarea
          placeholder="Paste thoughts, notes, an argument…"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button disabled={busy || !text.trim()} onClick={submit}>
          {busy ? 'Analyzing…' : 'Analyze'}
        </button>
        {note && <div className="note">{note}</div>}
      </section>
    </aside>
  );
}

function BlindSpotsSection({ detail }: { detail: MapDetail }) {
  const spots = detail.analysis.blindSpots;
  const empty =
    spots.underdeveloped.length === 0 &&
    spots.latentBridges.length === 0 &&
    spots.peripheralClusters.length === 0 &&
    spots.isolatedComponents === 0;
  if (empty) return null;

  return (
    <section>
      <h2>Blind spots</h2>
      {spots.underdeveloped.length > 0 && (
        <div className="blindspot-group">
          <h3>Mentioned, not integrated</h3>
          <p>
            {spots.underdeveloped
              .map((s) => `${s.label} (${s.frequency}×)`)
              .join(', ')}
          </p>
        </div>
      )}
      {spots.latentBridges.length > 0 && (
        <div className="blindspot-group">
          <h3>Latent bridges</h3>
          <p>
            {spots.latentBridges
              .map((b) => `${b.label} (${b.communitiesTouched} clusters)`)
              .join(', ')}
          </p>
        </div>
      )}
      {spots.peripheralClusters.length > 0 && (
        <div className="blindspot-group">
          <h3>Abandoned threads</h3>
          <p>{spots.peripheralClusters.map((c) => c.label).join(' · ')}</p>
        </div>
      )}
      {spots.isolatedComponents > 0 && (
        <div className="blindspot-group">
          <h3>Islands</h3>
          <p>
            {spots.isolatedComponents} disconnected component
            {spots.isolatedComponents > 1 ? 's' : ''}
          </p>
        </div>
      )}
    </section>
  );
}
