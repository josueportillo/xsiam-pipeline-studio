import { useEffect, useMemo, useState } from 'react';
import { loadCatalog, alertsFor, type CatalogSource } from '../kb/catalog';

export function useCatalog() {
  const [cat, setCat] = useState<Awaited<ReturnType<typeof loadCatalog>> | null>(null);
  useEffect(() => { let on = true; loadCatalog().then((c) => on && setCat(c)); return () => { on = false; }; }, []);
  return cat;
}

interface Props {
  onCustom: () => void;
  onKnown: (s: CatalogSource) => void;
  onClose: () => void;
}

export function AddSourceDialog({ onCustom, onKnown, onClose }: Props) {
  const cat = useCatalog();
  const [q, setQ] = useState('');
  const [alertOnly, setAlertOnly] = useState(true);

  const list = useMemo(() => {
    if (!cat) return [];
    const needle = q.toLowerCase().trim();
    return cat.sources.filter((s) =>
      (!alertOnly || s.alertSources.length > 0) &&
      (!needle || `${s.name} ${s.dataset} ${s.pack} ${s.alertSources.join(' ')}`.toLowerCase().includes(needle)));
  }, [cat, q, alertOnly]);

  const groups = useMemo(() => {
    const m = new Map<string, CatalogSource[]>();
    for (const s of list) {
      const key = s.alertSources[0] ?? 'Other Marketplace sources';
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(s);
    }
    return [...m.entries()].sort(([a], [b]) => (a.startsWith('Other') ? 1 : b.startsWith('Other') ? -1 : a.localeCompare(b)));
  }, [list]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h3>Add data source</h3>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
        <div className="add-choice">
          <button className="btn" onClick={onCustom}>
            <b>Custom data source</b>
            <span className="muted small">Name it yourself. Field tags use name heuristics and the closest catalog match from your sample.</span>
          </button>
        </div>
        <div className="row" style={{ margin: '12px 0' }}>
          <input className="search grow" autoFocus placeholder="Search known sources: vendor, product, dataset or alert source" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="toggle small"><input type="checkbox" checked={alertOnly} onChange={(e) => setAlertOnly(e.target.checked)} /> Only sources in the Analytics alerts reference</label>
        </div>
        {!cat && <p className="muted">Loading catalog…</p>}
        <div className="cat-list">
          {groups.map(([g, items]) => (
            <div key={g} className="cat-group">
              <div className="cat-group-head">{g} <span className="muted small">{items.length}</span></div>
              {items.map((s) => {
                const n = Object.values(s.fields);
                const alerts = alertsFor(s).reduce((t, a) => t + (a.count ?? 0), 0);
                return (
                  <button key={s.id} className="cat-item" onClick={() => onKnown(s)}>
                    <span><b>{s.name}</b> {s.native && <em className="tag">{s.dataset ? 'native' : 'reference only'}</em>}</span>
                    <span className="mono small muted">{s.dataset || '—'}</span>
                    <span className="small muted">
                      {s.rawOnly ? 'modeled from _raw_log' : n.length ? `${n.filter((x) => x.t === 'req').length} 🔒 · ${n.filter((x) => x.t === 'rec').length} ⭐ · ${n.filter((x) => x.t === 'un').length} ✂️` : 'no field data'}
                      {alerts > 0 && ` · ${alerts} analytics alerts`}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
          {cat && !list.length && <p className="muted">No match. Untick the filter to search all {cat.sources.length} sources, or add a custom source.</p>}
        </div>
        {cat && <p className="muted tiny">Catalog: Cortex Marketplace modeling rules ({cat.sources.length} sources, built {cat.generatedAt.slice(0, 10)}) plus curated Palo Alto Networks native sources.</p>}
      </div>
    </div>
  );
}
