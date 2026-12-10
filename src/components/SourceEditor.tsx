import { useMemo, useState } from 'react';
import type { ConditionOp, DataSource, DropCondition, Pipeline } from '../lib/types';
import { newPipeline, uid } from '../lib/types';
import { analyzeSource, matches, fmtBytes, fmtGB, fmtNum, fmtPct, type SourceAnalysis, type PipelineAnalysis } from '../lib/calc';
import { generateXql, parsingRuleHeader, datasetFor } from '../lib/xql';
import { DESTINATIONS, DOC_LINKS, WARNINGS, isSystemField } from '../kb/xsiam';
import type { LogFormat } from '../lib/parse';
import { useCatalog } from './AddSourceDialog';
import { alertsFor, recommendField, suggestMatches, TAG_INFO, CATALOG_DOCS, type CatalogSource, type FieldRec } from '../kb/catalog';

const OPS: { id: ConditionOp; label: string; hint: string }[] = [
  { id: 'eq', label: '=', hint: 'equals (supports * wildcard)' },
  { id: 'neq', label: '!=', hint: 'not equal' },
  { id: 'contains', label: 'contains', hint: 'substring' },
  { id: 'not_contains', label: 'not contains', hint: 'substring absent' },
  { id: 'in', label: 'in', hint: 'comma separated list' },
  { id: 'regex', label: '~= regex', hint: 'regular expression' },
  { id: 'incidr', label: 'incidr', hint: 'IPv4 CIDR(s), comma separated' },
  { id: 'is_empty', label: 'is empty', hint: 'missing or empty' },
];

const FORMATS: { id: LogFormat; label: string }[] = [
  { id: 'auto', label: 'Auto-detect' },
  { id: 'json', label: 'JSON / JSON Lines' },
  { id: 'cef', label: 'CEF' },
  { id: 'leef', label: 'LEEF' },
  { id: 'kv', label: 'key=value' },
  { id: 'csv', label: 'CSV (header row)' },
  { id: 'raw', label: 'Raw text' },
];

const destColor = (d: string) => DESTINATIONS.find((x) => x.id === d)?.color ?? '#94a3b8';
const destShort = (d: string) => DESTINATIONS.find((x) => x.id === d)?.short ?? 'No tier';

interface Props {
  source: DataSource;
  countLakeAsSavings: boolean;
  onChange: (s: DataSource) => void;
  onDelete: () => void;
}

export function SourceEditor({ source, countLakeAsSavings, onChange, onDelete }: Props) {
  const a = useMemo(() => analyzeSource(source, countLakeAsSavings), [source, countLakeAsSavings]);
  const [activeId, setActiveId] = useState(source.pipelines[0]?.id ?? '');
  const set = (patch: Partial<DataSource>) => onChange({ ...source, ...patch });
  const active = source.pipelines.find((p) => p.id === activeId) ?? source.pipelines[0];
  const activeA = a.pipelines.find((x) => x.pipeline.id === active?.id);
  const cat = useCatalog();
  const catSrc = cat?.sources.find((c) => c.id === source.catalogId) ?? null;

  const setPipeline = (p: Pipeline) => set({ pipelines: source.pipelines.map((x) => (x.id === p.id ? p : x)) });
  const addPipeline = (p: Pipeline) => { set({ pipelines: [...source.pipelines, p] }); setActiveId(p.id); };
  const removePipeline = (id: string) => {
    const rest = source.pipelines.filter((x) => x.id !== id);
    set({ pipelines: rest });
    setActiveId(rest[0]?.id ?? '');
  };
  const complement = (p: Pipeline) =>
    addPipeline(newPipeline({
      name: `${p.name} – complement`,
      conditionMode: p.conditionMode === 'drop' ? 'keep' : 'drop',
      conditions: p.conditions.map((c) => ({ ...c, id: uid() })),
      destination: p.destination === 'analytics' ? 'datalake' : p.destination === 'datalake' ? 'analytics' : '',
    }));

  const onFile = async (file: File) => {
    const text = await file.text();
    set({ sample: text, name: source.name === 'New data source' ? file.name.replace(/\.[^.]+$/, '') : source.name });
  };

  return (
    <div className="editor">
      <section className="card">
        <div className="card-head">
          <h3>Data source</h3>
          <button className="btn danger ghost" onClick={() => confirm(`Delete "${source.name}"?`) && onDelete()}>Delete source</button>
        </div>
        <div className="grid-4">
          <label>Name<input value={source.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label>Vendor<input value={source.vendor} placeholder="e.g. AMAZON" onChange={(e) => set({ vendor: e.target.value })} /></label>
          <label>Product<input value={source.product} placeholder="e.g. AWS" onChange={(e) => set({ product: e.target.value })} /></label>
          <label>Estimated raw volume
            <div className="row">
              <input type="number" min={0} value={source.volume.value || ''} placeholder="0" onChange={(e) => set({ volume: { ...source.volume, value: Number(e.target.value) } })} />
              <select value={source.volume.unit} onChange={(e) => set({ volume: { ...source.volume, unit: e.target.value as 'gbday' | 'eps' } })}>
                <option value="gbday">GB/day</option>
                <option value="eps">EPS</option>
              </select>
            </div>
          </label>
          <label>Sample format
            <select value={source.format} onChange={(e) => set({ format: e.target.value as LogFormat })}>
              {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </label>
          <label style={{ gridColumn: 'span 3' }}>Notes<input value={source.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
        </div>
        <CatalogLink source={source} catSrc={catSrc} all={cat?.sources ?? []} fields={a.allFields}
          onLink={(c) => set({ catalogId: c?.id, ...(c && !source.vendor && !source.product ? { vendor: c.vendor, product: c.product } : {}) })} />
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Log sample</h3>
          <label className="btn">Upload file<input type="file" hidden accept=".log,.txt,.json,.jsonl,.csv,.cef,.leef" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} /></label>
        </div>
        <textarea className="sample" value={source.sample} placeholder="Paste raw events here: one per line (JSON Lines, CEF, LEEF, key=value, CSV with header) or a JSON array." onChange={(e) => set({ sample: e.target.value })} />
        <p className="muted small">
          Detected format: <b>{a.format.toUpperCase()}</b> · {a.eventCount} events · {a.allFields.length} fields · {fmtBytes(a.beforeBytes)} total
          {a.parseErrors.length > 0 && <span className="warn"> · {a.parseErrors.length} lines could not be parsed</span>}
        </p>
      </section>

      {a.eventCount > 0 && <SplitSummary a={a} countLake={countLakeAsSavings} />}

      <section className="card">
        <div className="card-head">
          <h3>Pipelines for this source <span className="muted small">each pipeline sees the full stream; its filter decides what it keeps</span></h3>
          <div className="row">
            <button className="btn" onClick={() => addPipeline(newPipeline({ name: `Pipeline ${source.pipelines.length + 1}` }))}>+ Add pipeline</button>
            {active && <button className="btn" title="New pipeline with the opposite event filter, sent to the other tier" onClick={() => complement(active)}>+ Complementary pipeline</button>}
          </div>
        </div>
        <div className="ptabs">
          {source.pipelines.map((p) => {
            const pa = a.pipelines.find((x) => x.pipeline.id === p.id);
            return (
              <button key={p.id} className={p.id === active?.id ? 'active' : ''} onClick={() => setActiveId(p.id)} style={{ borderTopColor: destColor(p.destination) }}>
                <b>{p.name}</b>
                <span className="small" style={{ color: destColor(p.destination) }}>{destShort(p.destination)}</span>
                {pa && a.eventCount > 0 && <span className="muted small">{pa.keptEvents}/{a.eventCount} events · {fmtGB(pa.ingestedGBday)}/day</span>}
              </button>
            );
          })}
        </div>
        {source.pipelines.length === 0 && <p className="warn small">No pipelines: nothing from this source is ingested. Add a pipeline.</p>}
      </section>

      {active && activeA && (
        <PipelineEditor key={active.id} source={source} a={a} pa={activeA} p={active} catSrc={catSrc} catalogLoaded={!!cat} onChange={setPipeline}
          onDelete={source.pipelines.length > 1 ? () => removePipeline(active.id) : undefined} />
      )}
    </div>
  );
}

function SplitSummary({ a, countLake }: { a: SourceAnalysis; countLake: boolean }) {
  const pct = (b: number) => (a.beforeBytes ? (b / a.beforeBytes) * 100 : 0);
  const dup = Math.max(0, a.ingestedBytes - a.beforeBytes);
  return (
    <>
      <section className="kpis">
        <Kpi label="Avg event before" value={fmtBytes(a.avgEventBefore)} />
        <Kpi label="Ingested per raw event" value={fmtBytes(a.avgEventAfter)} sub="all pipelines" />
        <Kpi label="To Analytics" value={`${fmtGB(a.analyticsGBday)}/day`} sub={fmtPct(pct(a.analyticsBytes) / 100)} />
        <Kpi label="To Data Lake" value={`${fmtGB(a.lakeGBday)}/day`} sub={fmtPct(pct(a.lakeBytes) / 100)} />
        <Kpi label="Dropped before ingestion" value={`${fmtGB(a.droppedGBday)}/day`} sub={`filtered fields ${fmtBytes(a.removedFieldBytes)} in sample`} />
        <Kpi label={countLake ? 'Savings (dropped + Data Lake)' : 'Savings (dropped only)'} value={fmtPct(a.reduction)} sub={a.dailyGB ? `${fmtGB(a.savedGBday)}/day of ${fmtGB(a.dailyGB)} · ${fmtNum(a.dailyEps)} EPS` : 'set a volume above'} accent />
      </section>
      <section className="card">
        <div className="split-bar">
          <span style={{ width: `${pct(a.analyticsBytes)}%`, background: destColor('analytics') }} title="Analytics" />
          <span style={{ width: `${pct(a.lakeBytes)}%`, background: destColor('datalake') }} title="Data Lake" />
          <span style={{ width: `${pct(a.unassignedBytes)}%`, background: '#94a3b8' }} title="No tier selected" />
          <span style={{ width: `${pct(a.droppedBytes)}%`, background: 'repeating-linear-gradient(45deg,#f59e0b33,#f59e0b33 6px,#f59e0b66 6px,#f59e0b66 12px)' }} title="Dropped" />
        </div>
        <div className="legend small">
          <span className="lg" style={{ background: destColor('analytics') }} /> Analytics {fmtPct(pct(a.analyticsBytes) / 100)}
          <span className="lg" style={{ background: destColor('datalake') }} /> Data Lake {fmtPct(pct(a.lakeBytes) / 100)}
          {a.unassignedBytes > 0 && <><span className="lg" style={{ background: '#94a3b8' }} /> No tier {fmtPct(pct(a.unassignedBytes) / 100)}</>}
          <span className="lg" style={{ background: '#f59e0b88' }} /> Dropped {fmtPct(pct(a.droppedBytes) / 100)}
        </div>
        {a.duplicatedEvents > 0 && <p className="warn small">⚠ {a.duplicatedEvents} of {a.eventCount} sample events are kept by more than one pipeline, so they are ingested more than once{dup > 0 ? ` (${fmtBytes(dup)} more than the raw sample)` : ''}. Use a complementary pipeline for a clean split.</p>}
        {a.orphanEvents > 0 && <p className="muted small">{a.orphanEvents} of {a.eventCount} sample events are kept by no pipeline and are fully dropped ({fmtBytes(a.orphanBytes)}).</p>}
        <p className="muted small">Assumption: every pipeline of a vendor-product receives the full stream. The docs don't state how events are distributed across pipelines; validate in the tenant.</p>
      </section>
    </>
  );
}

function CatalogLink({ source, catSrc, all, fields, onLink }: { source: DataSource; catSrc: CatalogSource | null; all: CatalogSource[]; fields: string[]; onLink: (c: CatalogSource | null) => void }) {
  const suggestions = useMemo(() => (catSrc ? [] : suggestMatches(all, fields)), [catSrc, all, fields]);
  if (!all.length) return null;
  if (catSrc) {
    const alerts = alertsFor(catSrc);
    return (
      <div className="catlink">
        <div>
          <span className="muted small">Known source:</span> <b>{catSrc.name}</b> <span className="mono small muted">{catSrc.dataset}</span>
          {catSrc.stories.map((st) => <a key={st} className="tag" href={st === 'network' ? CATALOG_DOCS.network : CATALOG_DOCS.auth} target="_blank" rel="noreferrer">{st} story</a>)}
          <button className="btn ghost small" onClick={() => onLink(null)}>Unlink</button>
        </div>
        {alerts.length > 0 && (
          <div className="small">Analytics alert sources: {alerts.map((x, i) => (
            <span key={x.source}>{i > 0 && ', '}<a href={x.url} target="_blank" rel="noreferrer">{x.source}</a>{x.count != null && ` (${x.count} alerts)`}</span>
          ))}</div>
        )}
        {catSrc.rawOnly && <p className="warn small">⚠ This source is modeled straight from <span className="mono">_raw_log</span>: dropping parsed fields saves nothing and doesn't affect analytics. Save volume with event filters or sampling instead.</p>}
        {catSrc.note && <p className="muted small">{catSrc.note}</p>}
      </div>
    );
  }
  return (
    <div className="catlink">
      <span className="muted small">Custom source. Possible matches from the sample, link one to get field recommendations:</span>
      {suggestions.map((m) => (
        <button key={m.source.id} className="chip" title={`${m.hit} of the sample fields are columns of ${m.source.dataset}`} onClick={() => onLink(m.source)}>
          {m.source.name} · {m.source.dataset} ({m.hit} fields match)
        </button>
      ))}
      <select className="inline-select" value="" onChange={(e) => { const c = all.find((x) => x.id === e.target.value); if (c) onLink(c); }}>
        <option value="">Choose from catalog…</option>
        {all.filter((c) => Object.keys(c.fields).length || c.rawOnly).map((c) => <option key={c.id} value={c.id}>{c.name} – {c.dataset}</option>)}
      </select>
      {!suggestions.length && fields.length > 0 && <span className="muted small">No close match from the sample; tags use name heuristics.</span>}
      {source.sample === '' && <span className="muted small">Paste a sample to get suggestions.</span>}
    </div>
  );
}

function PipelineEditor({ source, a, pa, p, catSrc, catalogLoaded, onChange, onDelete }: { source: DataSource; a: SourceAnalysis; pa: PipelineAnalysis; p: Pipeline; catSrc: CatalogSource | null; catalogLoaded: boolean; onChange: (p: Pipeline) => void; onDelete?: () => void }) {
  const xql = useMemo(() => generateXql(source, p, a.allFields, a.numericFields), [source, p, a]);
  const header = parsingRuleHeader(source, p);
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState('');
  const [previewIdx, setPreviewIdx] = useState(0);
  const set = (patch: Partial<Pipeline>) => onChange({ ...p, ...patch });
  const dropped = new Set(p.droppedFields);

  const toggleField = (f: string) => {
    if (isSystemField(f)) return;
    set({ droppedFields: dropped.has(f) ? p.droppedFields.filter((x) => x !== f) : [...p.droppedFields, f] });
  };
  const setAll = (keep: boolean) => set({ droppedFields: keep ? [] : a.allFields.filter((f) => !isSystemField(f)) });
  const recs = useMemo(() => new Map<string, FieldRec>(a.allFields.map((f) => [f, recommendField(catSrc, f)])), [a.allFields, catSrc]);
  const applyRecommended = () => set({ droppedFields: a.allFields.filter((f) => !isSystemField(f) && !TAG_INFO[recs.get(f)!.tag].keep) });
  const applyMinimal = () => set({ droppedFields: a.allFields.filter((f) => !isSystemField(f) && !['req', 'h-req', 'extra'].includes(recs.get(f)!.tag)) });
  const droppedReq = p.droppedFields.filter((f) => ['req', 'h-req'].includes(recs.get(f)?.tag ?? ''));
  const droppedRec = p.droppedFields.filter((f) => ['rec', 'extra'].includes(recs.get(f)?.tag ?? ''));
  const recSavings = a.stats.filter((s) => !isSystemField(s.name) && !TAG_INFO[recs.get(s.name)?.tag ?? 'h-rec'].keep).reduce((t, s) => t + s.shareOfVolume, 0);
  const isAnalytics = p.destination !== 'datalake';
  const alerts = alertsFor(catSrc);
  const alertCount = alerts.reduce((t, x) => t + (x.count ?? 0), 0);
  const addCondition = (c?: Partial<DropCondition>) =>
    set({ conditions: [...p.conditions, { id: uid(), field: c?.field ?? a.allFields[0] ?? '', op: c?.op ?? 'eq', value: c?.value ?? '' }] });
  const updateCondition = (id: string, patch: Partial<DropCondition>) =>
    set({ conditions: p.conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  const stats = a.stats.filter((s) => s.name.toLowerCase().includes(search.toLowerCase()));
  const maxShare = Math.max(0.0001, ...a.stats.map((s) => s.shareOfVolume));
  const preview = a.events[previewIdx];
  const previewResult = pa.perEvent[previewIdx];
  const copy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(''), 1500);
  };

  return (
    <>
      <section className="card" style={{ borderTop: `3px solid ${destColor(p.destination)}` }}>
        <div className="card-head">
          <h3>Pipeline settings</h3>
          {onDelete && <button className="btn danger ghost" onClick={() => confirm(`Delete pipeline "${p.name}"?`) && onDelete()}>Delete pipeline</button>}
        </div>
        <div className="grid-4">
          <label>Pipeline name<input value={p.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label>Destination tier
            <select value={p.destination} onChange={(e) => set({ destination: e.target.value as Pipeline['destination'] })}>
              <option value="">Select destination…</option>
              {DESTINATIONS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </label>
          <label>Target dataset<input value={p.dataset} placeholder={datasetFor(source, { ...p, dataset: '' })} onChange={(e) => set({ dataset: e.target.value })} /></label>
          <label>Data sampling ratio: <b>{p.samplingRatio >= 100 ? 'off' : p.samplingRatio + '%'}</b>
            <input type="range" min={1} max={100} value={p.samplingRatio} onChange={(e) => set({ samplingRatio: Number(e.target.value) })} />
          </label>
        </div>
        {p.samplingRatio < 100 && <p className="hint">{WARNINGS.sampling}</p>}
        <div className="kpis" style={{ marginTop: 12, gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
          <Kpi label="Events kept" value={`${pa.keptEvents} / ${a.eventCount}`} />
          <Kpi label="Share of raw volume" value={fmtPct(pa.share)} />
          <Kpi label="Ingested by this pipeline" value={`${fmtGB(pa.ingestedGBday)}/day`} />
          <Kpi label="Filtered fields" value={fmtBytes(pa.removedFieldBytes)} sub="in kept sample events" />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Events
            <select className="inline-select" value={p.conditionMode} onChange={(e) => set({ conditionMode: e.target.value as Pipeline['conditionMode'] })}>
              <option value="drop">Drop events where any condition matches</option>
              <option value="keep">Keep only events where any condition matches</option>
            </select>
          </h3>
          <button className="btn" onClick={() => addCondition()}>+ Add condition</button>
        </div>
        {p.conditions.length === 0 && <p className="muted small">No conditions: this pipeline keeps every event.</p>}
        {p.conditions.map((c) => {
          const hits = a.events.filter((e) => matches(e, c)).length;
          return (
            <div key={c.id} className="cond">
              <select value={c.field} onChange={(e) => updateCondition(c.id, { field: e.target.value })}>
                {!a.allFields.includes(c.field) && <option value={c.field}>{c.field || 'field'}</option>}
                {a.allFields.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <select value={c.op} onChange={(e) => updateCondition(c.id, { op: e.target.value as ConditionOp })}>
                {OPS.map((o) => <option key={o.id} value={o.id} title={o.hint}>{o.label}</option>)}
              </select>
              {c.op !== 'is_empty' && <input value={c.value} placeholder={OPS.find((o) => o.id === c.op)?.hint} onChange={(e) => updateCondition(c.id, { value: e.target.value })} />}
              <button className="btn ghost danger" onClick={() => set({ conditions: p.conditions.filter((x) => x.id !== c.id) })}>Remove</button>
              <span className="muted small">matches {hits} of {a.eventCount} sample events</span>
            </div>
          );
        })}
      </section>

      {a.eventCount > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>Field selection <span className="muted small">click a row to keep or filter the field in this pipeline</span></h3>
            <div className="row">
              <input className="search" placeholder="Search fields" value={search} onChange={(e) => setSearch(e.target.value)} />
              {catalogLoaded && <button className="btn" title="Keep every field the data model reads; drop fields it doesn't use" onClick={applyRecommended}>Apply recommended</button>}
              {catalogLoaded && !isAnalytics && <button className="btn ghost" title="Keep only stitching and story fields (🔒). For Data Lake pipelines" onClick={applyMinimal}>Minimal 🔒 only</button>}
              <button className="btn ghost" onClick={() => setAll(true)}>Keep all</button>
              <button className="btn ghost" onClick={() => setAll(false)}>Filter all</button>
              <select className="btn ghost" value={p.fieldsMode} onChange={(e) => set({ fieldsMode: e.target.value as 'exclude' | 'include' })} title="How the fields stage is written">
                <option value="exclude">Rule: fields - (exclude list)</option>
                <option value="include">Rule: fields (keep list)</option>
              </select>
            </div>
          </div>
          <div className="field-table">
            <div className="ft-row ft-head">
              <span>Keep</span><span>Field</span><span>Analytics</span><span>Present</span><span>Avg size</span><span>Share of volume</span><span>Sample values</span>
            </div>
            {stats.map((s) => {
              const isDropped = dropped.has(s.name);
              const sys = isSystemField(s.name);
              return (
                <div key={s.name} className={`ft-row ${isDropped ? 'dropped' : ''}`} onClick={() => toggleField(s.name)}>
                  <span><input type="checkbox" checked={!isDropped} disabled={sys} readOnly /></span>
                  <span className="mono">{s.name}{sys && <em className="tag">system</em>}</span>
                  <FieldTagCell rec={sys ? null : recs.get(s.name) ?? null} />
                  <span>{Math.round((s.presence / a.eventCount) * 100)}%</span>
                  <span>{fmtBytes(s.avgBytes)}</span>
                  <span className="bar-cell"><span className="bar" style={{ width: `${(s.shareOfVolume / maxShare) * 100}%` }} /><b>{fmtPct(s.shareOfVolume)}</b></span>
                  <span className="values" onClick={(e) => e.stopPropagation()}>
                    {s.samples.slice(0, 3).map((v, i) => (
                      <button key={i} className="chip" title="Add an event condition with this value" onClick={() => addCondition({ field: s.name, op: 'eq', value: v })}>{v || '""'}</button>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
          <RecommendationNotes catSrc={catSrc} isAnalytics={isAnalytics} droppedReq={droppedReq} droppedRec={droppedRec} recs={recs} alertCount={alertCount} alerts={alerts} recSavings={recSavings} />
          <p className="muted small">Tip: click a sample value to add an event condition on that value.</p>
        </section>
      )}

      {a.eventCount > 0 && (
        <section className="card">
          <div className="card-head"><h3>Per-event size in this pipeline: before and after</h3></div>
          <div className="events">
            {pa.perEvent.slice(0, 200).map((r) => (
              <div key={r.index} className={`ev ${previewIdx === r.index ? 'sel' : ''}`} onClick={() => setPreviewIdx(r.index)}>
                <span className="mono">#{r.index + 1}</span>
                <span className="ev-bars">
                  <span className="b-before" style={{ width: '100%' }} />
                  <span className={`b-after ${r.filteredOut ? 'gone' : ''}`} style={{ width: `${r.before ? (r.after / r.before) * 100 : 0}%`, background: destColor(p.destination) }} />
                </span>
                <span>{fmtBytes(r.before)} → {r.filteredOut ? <b className="warn">not in this pipeline</b> : fmtBytes(r.after)}</span>
                <span className="accent">−{fmtPct(r.before ? (r.before - r.after) / r.before : 0)}</span>
              </div>
            ))}
          </div>
          {preview && previewResult && (
            <div className="preview">
              <div className="muted small">Event #{preview.index + 1}: struck-through fields are filtered. Sampling is not shown per event.</div>
              <div className="pv-fields">
                {preview.fields.map((f) => (
                  <span key={f.name} className={`pv ${previewResult.filteredOut || dropped.has(f.name) ? 'off' : ''}`} title={`${f.bytes} bytes`}>
                    <b>{f.name}</b>={f.value.length > 120 ? f.value.slice(0, 117) + '…' : f.value}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h3>Generated XQL filter rule</h3>
          <button className="btn primary" onClick={() => copy('xql', xql.xql)}>{copied === 'xql' ? 'Copied' : 'Copy XQL'}</button>
        </div>
        <pre className="xql">{xql.xql}</pre>
        {xql.warnings.map((w, i) => <p key={i} className="warn small">⚠ {w}</p>)}
        <div className="card-head" style={{ marginTop: 12 }}>
          <h3>Parsing rule header <span className="muted small">sets the target dataset and tier</span></h3>
          <button className="btn" onClick={() => copy('hdr', header)}>{copied === 'hdr' ? 'Copied' : 'Copy'}</button>
        </div>
        <pre className="xql">{header}</pre>
        <p className="muted small">
          In XSIAM the pipeline destination is read-only and follows the parsing rule. Data Lake datasets use <span className="mono">tier=lake</span> and the <span className="mono">_lake_raw</span> suffix.
          {' '}{WARNINGS.simulate} <a href={DOC_LINKS.configurePipelines} target="_blank" rel="noreferrer">Docs</a> · <a href={DOC_LINKS.dataLakeTier} target="_blank" rel="noreferrer">Data Lake tier</a>
        </p>
      </section>
    </>
  );
}

function FieldTagCell({ rec }: { rec: FieldRec | null }) {
  if (!rec) return <span />;
  const t = TAG_INFO[rec.tag];
  const title = `${t.label}${rec.tag.startsWith('h-') ? ' (heuristic)' : ''}: ${rec.reason}${rec.xdm.length ? `\nXDM: ${rec.xdm.join(', ')}` : ''}`;
  return <span><em className={`ftag ${t.cls}`} title={title}>{t.icon} {t.label}</em></span>;
}

function RecommendationNotes({ catSrc, isAnalytics, droppedReq, droppedRec, recs, alerts, alertCount, recSavings }: {
  catSrc: CatalogSource | null; isAnalytics: boolean; droppedReq: string[]; droppedRec: string[]; recs: Map<string, FieldRec>;
  alerts: ReturnType<typeof alertsFor>; alertCount: number; recSavings: number;
}) {
  const xdmOf = (fs: string[]) => [...new Set(fs.flatMap((f) => recs.get(f)?.xdm ?? []))];
  return (
    <div className="recs">
      <p className="small">
        <b>Recommendation:</b> {recSavings > 0 ? <>dropping the ✂️ fields removes about <b>{fmtPct(recSavings)}</b> of the raw volume without touching the data model.</> : 'every field in the sample is used by the data model or unknown, so savings must come from event filters or sampling.'}
        {' '}{catSrc ? <>Tags come from the official modeling rules of <span className="mono">{catSrc.dataset || catSrc.name}</span>.</> : 'No known source linked: tags are name-based guesses.'}
        {' '}<a href={CATALOG_DOCS.network} target="_blank" rel="noreferrer">Network story fields</a> · <a href={CATALOG_DOCS.auth} target="_blank" rel="noreferrer">Authentication story fields</a> · <a href={CATALOG_DOCS.alerts} target="_blank" rel="noreferrer">Alerts by data source</a>
      </p>
      {droppedReq.length > 0 && (
        <p className={isAnalytics ? 'warn small strong' : 'warn small'}>
          {isAnalytics ? '⛔' : '⚠'} {droppedReq.length} required field{droppedReq.length > 1 ? 's are' : ' is'} filtered: <span className="mono">{droppedReq.join(', ')}</span>.
          {' '}{isAnalytics
            ? <>Events lose {xdmOf(droppedReq).length ? <span className="mono">{xdmOf(droppedReq).join(', ')}</span> : 'their stitching fields'}.
                {' '}{catSrc?.stories.length ? `${catSrc.stories.join(' and ')} stories drop events with a missing mandatory field, so analytics and stitching break` : 'XSIAM uses these to stitch events to users, hosts and connections, so analytics loses context'}
                {alerts.length > 0 ? <> for the analytics alerts of {alerts.map((x) => x.source).join(', ')}{alertCount > 0 ? ` (up to ${alertCount} alerts)` : ''}</> : ''}.</>
            : <>This pipeline goes to Data Lake, which isn't used by analytics, but these fields are still needed to stitch the events in investigations and queries.</>}
        </p>
      )}
      {droppedRec.length > 0 && (
        <p className="muted small">ⓘ {droppedRec.length} modeled field{droppedRec.length > 1 ? 's' : ''} filtered ({droppedRec.slice(0, 8).join(', ')}{droppedRec.length > 8 ? '…' : ''}): the matching XDM fields will be empty in queries, dashboards and some detectors.</p>
      )}
    </div>
  );
}

export function Kpi({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className={`kpi ${accent ? 'accent' : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}
