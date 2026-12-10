import { lazy, Suspense, useMemo, useState } from 'react';
import { useStore, downloadJson } from './lib/store';
import { analyzeSource, fmtGB, fmtPct, type SourceAnalysis } from './lib/calc';
import { newSource, type DataSource, type Workspace } from './lib/types';
import { AddSourceDialog } from './components/AddSourceDialog';
import { SourceEditor } from './components/SourceEditor';
import { Dashboard } from './components/Dashboard';
const PipelineDiagram = lazy(() => import('./components/PipelineDiagram').then((m) => ({ default: m.PipelineDiagram })));
import { KnowledgeBase } from './components/KnowledgeBase';
import { demoWorkspace } from './lib/demo';

type Tab = 'dashboard' | 'sources' | 'diagram' | 'kb';

export default function App() {
  const store = useStore();
  const ws = store.active;
  const [tab, setTab] = useState<Tab>('dashboard');
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);

  const analyses = useMemo(() => {
    const m = new Map<string, SourceAnalysis>();
    ws?.sources.forEach((s) => m.set(s.id, analyzeSource(s, ws.countLakeAsSavings)));
    return m;
  }, [ws]);

  const activeSource = ws?.sources.find((s) => s.id === activeSourceId) ?? ws?.sources[0] ?? null;

  const newWs = () => {
    const name = prompt('Workspace name (for example the customer name)');
    if (!name) return;
    store.addWorkspace(name, name);
    setTab('sources');
  };

  const importWs = (file: File) => {
    file.text().then((t) => {
      try {
        const w = JSON.parse(t) as Workspace;
        if (!w.id || !Array.isArray(w.sources)) throw new Error('bad');
        store.importWorkspace(w);
      } catch {
        alert('That file is not a workspace export.');
      }
    });
  };

  const [picker, setPicker] = useState(false);
  const addSource = () => setPicker(true);
  const createSource = (partial: Partial<DataSource>) => {
    setPicker(false);
    if (!ws) return;
    const s = newSource(partial);
    store.upsertSource(ws.id, s);
    setActiveSourceId(s.id);
    setTab('sources');
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="logo">◆</div>
          <div><b>XSIAM Pipeline Studio</b><div className="muted small">Filter rules · savings</div></div>
        </div>
        <div className="side-head">
          <span>Workspaces</span>
          <button className="btn small" onClick={newWs}>+ New</button>
        </div>
        <nav className="ws-list">
          {store.state.workspaces.map((w) => (
            <a key={w.id} className={w.id === ws?.id ? 'active' : ''} onClick={() => { store.setActive(w.id); setActiveSourceId(null); }}>
              <span>{w.name}</span>
              <span className="muted small">{w.sources.length} sources</span>
            </a>
          ))}
        </nav>
        <div className="side-actions">
          <label className="btn ghost small">Import<input type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && importWs(e.target.files[0])} /></label>
          {ws && <button className="btn ghost small" onClick={() => downloadJson(`${ws.name.replace(/\W+/g, '_')}.workspace.json`, ws)}>Export</button>}
          <button className="btn ghost small" onClick={() => store.importWorkspace(demoWorkspace())}>Add demo</button>
        </div>
        <p className="muted tiny">Data stays in this browser (local storage). Export a workspace to share or back it up.</p>
      </aside>

      <main>
        {!ws ? (
          <div className="empty"><h2>Create a workspace for a customer to start.</h2><button className="btn primary" onClick={newWs}>+ New workspace</button></div>
        ) : (
          <>
            <header className="topbar">
              <div>
                <input className="ws-title" value={ws.name} onChange={(e) => store.updateWorkspace(ws.id, { name: e.target.value })} />
                <div className="muted small">Customer: <input className="inline" value={ws.customer} placeholder="customer" onChange={(e) => store.updateWorkspace(ws.id, { customer: e.target.value })} /></div>
              </div>
              <div className="row">
                <button className="btn danger ghost small" onClick={() => confirm(`Delete workspace "${ws.name}"? Export it first if you need it.`) && store.deleteWorkspace(ws.id)}>Delete workspace</button>
              </div>
            </header>
            <div className="tabs">
              {(['dashboard', 'sources', 'diagram', 'kb'] as Tab[]).map((t) => (
                <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                  {{ dashboard: 'Dashboard', sources: 'Data sources & rules', diagram: 'Pipeline diagram', kb: 'Knowledge base' }[t]}
                </button>
              ))}
            </div>

            {tab === 'dashboard' && (
              <Dashboard ws={ws} analyses={analyses}
                onUpdateSource={(s) => store.upsertSource(ws.id, s)}
                onUpdateWorkspace={(p) => store.updateWorkspace(ws.id, p)}
                onOpenSource={(id) => { setActiveSourceId(id); setTab('sources'); }} />
            )}

            {tab === 'sources' && (
              <div className="sources-layout">
                <div className="source-list">
                  <button className="btn primary block" onClick={addSource}>+ Add data source</button>
                  {ws.sources.map((s) => {
                    const a = analyses.get(s.id);
                    return (
                      <a key={s.id} className={s.id === activeSource?.id ? 'active' : ''} onClick={() => setActiveSourceId(s.id)}>
                        <b>{s.name}</b>
                        <span className="muted small">{s.vendor || '—'} / {s.product || '—'}</span>
                        {a && a.eventCount > 0 && <span className="small accent">−{fmtPct(a.reduction)} · {fmtGB(a.savedGBday)}/day</span>}
                      </a>
                    );
                  })}
                </div>
                {activeSource ? (
                  <SourceEditor key={activeSource.id} source={activeSource} countLakeAsSavings={ws.countLakeAsSavings}
                    onChange={(s) => store.upsertSource(ws.id, s)}
                    onDelete={() => { store.deleteSource(ws.id, activeSource.id); setActiveSourceId(null); }} />
                ) : (
                  <div className="empty"><p>No data sources yet.</p><button className="btn primary" onClick={addSource}>+ Add data source</button></div>
                )}
              </div>
            )}

            {tab === 'diagram' && (
              <Suspense fallback={<p className="muted">Loading 3D view…</p>}>
                <PipelineDiagram key={ws.id} ws={ws} analyses={analyses}
                  onUpdateSource={(s) => store.upsertSource(ws.id, s)}
                  onUpdateWorkspace={(p) => store.updateWorkspace(ws.id, p)}
                  onOpenSource={(id) => { setActiveSourceId(id); setTab('sources'); }} />
              </Suspense>
            )}

            {tab === 'kb' && <KnowledgeBase />}
          </>
        )}
      </main>
      {picker && (
        <AddSourceDialog onClose={() => setPicker(false)} onCustom={() => createSource({})}
          onKnown={(c) => createSource({ name: c.name, vendor: c.vendor, product: c.product, catalogId: c.id, notes: c.note ?? '' })} />
      )}
    </div>
  );
}
