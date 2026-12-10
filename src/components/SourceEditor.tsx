import { useMemo, useState } from 'react';
import type { ConditionOp, DataSource, DropCondition } from '../lib/types';
import { uid } from '../lib/types';
import { analyzeSource, matches, fmtBytes, fmtGB, fmtNum, fmtPct } from '../lib/calc';
import { generateXql } from '../lib/xql';
import { DESTINATIONS, DOC_LINKS, WARNINGS, isSystemField } from '../kb/xsiam';
import type { LogFormat } from '../lib/parse';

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

interface Props {
  source: DataSource;
  onChange: (s: DataSource) => void;
  onDelete: () => void;
}

export function SourceEditor({ source, onChange, onDelete }: Props) {
  const a = useMemo(() => analyzeSource(source), [source]);
  const xql = useMemo(() => generateXql(source, a.allFields, a.numericFields), [source, a]);
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const set = (patch: Partial<DataSource>) => onChange({ ...source, ...patch });
  const dropped = new Set(source.droppedFields);

  const toggleField = (f: string) => {
    if (isSystemField(f)) return;
    set({ droppedFields: dropped.has(f) ? source.droppedFields.filter((x) => x !== f) : [...source.droppedFields, f] });
  };
  const setAll = (keep: boolean) => set({ droppedFields: keep ? [] : a.allFields.filter((f) => !isSystemField(f)) });

  const addCondition = (c?: Partial<DropCondition>) =>
    set({ conditions: [...source.conditions, { id: uid(), field: c?.field ?? a.allFields[0] ?? '', op: c?.op ?? 'eq', value: c?.value ?? '' }] });
  const updateCondition = (id: string, patch: Partial<DropCondition>) =>
    set({ conditions: source.conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  const onFile = async (file: File) => {
    const text = await file.text();
    set({ sample: text, name: source.name === 'New data source' ? file.name.replace(/\.[^.]+$/, '') : source.name });
  };

  const stats = a.stats.filter((s) => s.name.toLowerCase().includes(search.toLowerCase()));
  const maxShare = Math.max(0.0001, ...a.stats.map((s) => s.shareOfVolume));
  const preview = a.events[previewIdx];
  const previewResult = a.perEvent[previewIdx];

  const copy = async () => {
    await navigator.clipboard.writeText(xql.xql);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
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
          <label>Destination
            <select value={source.destination} onChange={(e) => set({ destination: e.target.value as DataSource['destination'] })}>
              <option value="">Select destination…</option>
              {DESTINATIONS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </label>
          <label>Estimated volume
            <div className="row">
              <input type="number" min={0} value={source.volume.value || ''} placeholder="0" onChange={(e) => set({ volume: { ...source.volume, value: Number(e.target.value) } })} />
              <select value={source.volume.unit} onChange={(e) => set({ volume: { ...source.volume, unit: e.target.value as 'gbday' | 'eps' } })}>
                <option value="gbday">GB/day</option>
                <option value="eps">EPS</option>
              </select>
            </div>
          </label>
          <label>Data sampling ratio: <b>{source.samplingRatio >= 100 ? 'off' : source.samplingRatio + '%'}</b>
            <input type="range" min={1} max={100} value={source.samplingRatio} onChange={(e) => set({ samplingRatio: Number(e.target.value) })} />
          </label>
          <label>Sample format
            <select value={source.format} onChange={(e) => set({ format: e.target.value as LogFormat })}>
              {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </label>
          <label>Notes<input value={source.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
        </div>
        {source.samplingRatio < 100 && <p className="hint">{WARNINGS.sampling}</p>}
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

      {a.eventCount > 0 && (
        <>
          <section className="kpis">
            <Kpi label="Avg event before" value={fmtBytes(a.avgEventBefore)} />
            <Kpi label="Avg event after" value={fmtBytes(a.avgEventAfter)} />
            <Kpi label="Ingestion saving" value={fmtPct(a.reduction)} accent />
            <Kpi label="Filtered field volume (sample)" value={fmtBytes(a.removedFieldBytes)} sub={`${fmtPct(a.beforeBytes ? a.removedFieldBytes / a.beforeBytes : 0)} of sample`} />
            <Kpi label="Dropped events" value={`${a.droppedEventCount} / ${a.eventCount}`} sub={fmtBytes(a.droppedEventBytes)} />
            <Kpi label="Pipeline volume (GB saved/day)" value={fmtGB(a.savedGBday)} sub={a.dailyGB ? `of ${fmtGB(a.dailyGB)}/day · ${fmtNum(a.dailyEps)} EPS` : 'set a volume above'} accent />
          </section>

          <section className="card">
            <div className="card-head">
              <h3>Field selection <span className="muted small">click a row to keep or filter the field</span></h3>
              <div className="row">
                <input className="search" placeholder="Search fields" value={search} onChange={(e) => setSearch(e.target.value)} />
                <button className="btn ghost" onClick={() => setAll(true)}>Keep all</button>
                <button className="btn ghost" onClick={() => setAll(false)}>Filter all</button>
                <select className="btn ghost" value={source.fieldsMode} onChange={(e) => set({ fieldsMode: e.target.value as 'exclude' | 'include' })} title="How the fields stage is written">
                  <option value="exclude">Rule: fields - (exclude list)</option>
                  <option value="include">Rule: fields (keep list)</option>
                </select>
              </div>
            </div>
            <div className="field-table">
              <div className="ft-row ft-head">
                <span>Keep</span><span>Field</span><span>Present</span><span>Avg size</span><span>Share of volume</span><span>Sample values</span>
              </div>
              {stats.map((s) => {
                const isDropped = dropped.has(s.name);
                const sys = isSystemField(s.name);
                return (
                  <div key={s.name} className={`ft-row ${isDropped ? 'dropped' : ''}`} onClick={() => toggleField(s.name)}>
                    <span><input type="checkbox" checked={!isDropped} disabled={sys} readOnly /></span>
                    <span className="mono">{s.name}{sys && <em className="tag">system</em>}</span>
                    <span>{Math.round((s.presence / a.eventCount) * 100)}%</span>
                    <span>{fmtBytes(s.avgBytes)}</span>
                    <span className="bar-cell"><span className="bar" style={{ width: `${(s.shareOfVolume / maxShare) * 100}%` }} /><b>{fmtPct(s.shareOfVolume)}</b></span>
                    <span className="values" onClick={(e) => e.stopPropagation()}>
                      {s.samples.slice(0, 3).map((v, i) => (
                        <button key={i} className="chip" title="Drop events with this value" onClick={() => addCondition({ field: s.name, op: 'eq', value: v })}>{v || '""'}</button>
                      ))}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="muted small">Tip: click a sample value to add a "drop events where field = value" condition.</p>
          </section>

          <section className="card">
            <div className="card-head">
              <h3>Drop events <span className="muted small">an event is dropped when any condition matches</span></h3>
              <button className="btn" onClick={() => addCondition()}>+ Add condition</button>
            </div>
            {source.conditions.length === 0 && <p className="muted small">No event conditions. Only field filtering is applied.</p>}
            {source.conditions.map((c) => {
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
                  <button className="btn ghost danger" onClick={() => set({ conditions: source.conditions.filter((x) => x.id !== c.id) })}>Remove</button>
                  <span className="muted small">matches {hits} of {a.eventCount} sample events</span>
                </div>
              );
            })}
          </section>

          <section className="card">
            <div className="card-head"><h3>Per-event size: before and after</h3></div>
            <div className="events">
              {a.perEvent.slice(0, 200).map((r) => (
                <div key={r.index} className={`ev ${previewIdx === r.index ? 'sel' : ''}`} onClick={() => setPreviewIdx(r.index)}>
                  <span className="mono">#{r.index + 1}</span>
                  <span className="ev-bars">
                    <span className="b-before" style={{ width: '100%' }} />
                    <span className={`b-after ${r.droppedByCondition ? 'gone' : ''}`} style={{ width: `${r.before ? (r.after / r.before) * 100 : 0}%` }} />
                  </span>
                  <span>{fmtBytes(r.before)} → {r.droppedByCondition ? <b className="warn">dropped</b> : fmtBytes(r.after)}</span>
                  <span className="accent">−{fmtPct(r.before ? (r.before - r.after) / r.before : 0)}</span>
                </div>
              ))}
            </div>
            {preview && previewResult && (
              <div className="preview">
                <div className="muted small">Event #{preview.index + 1}: struck-through fields are filtered. Sampling is not shown per event.</div>
                <div className="pv-fields">
                  {preview.fields.map((f) => (
                    <span key={f.name} className={`pv ${previewResult.droppedByCondition || dropped.has(f.name) ? 'off' : ''}`} title={`${f.bytes} bytes`}>
                      <b>{f.name}</b>={f.value.length > 120 ? f.value.slice(0, 117) + '…' : f.value}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        </>
      )}

      <section className="card">
        <div className="card-head">
          <h3>Generated XQL filter rule</h3>
          <button className="btn primary" onClick={copy}>{copied ? 'Copied' : 'Copy XQL'}</button>
        </div>
        <pre className="xql">{xql.xql}</pre>
        {xql.warnings.map((w, i) => <p key={i} className="warn small">⚠ {w}</p>)}
        <p className="muted small">{WARNINGS.simulate} Supported stages: filter, fields, switch. <a href={DOC_LINKS.configurePipelines} target="_blank" rel="noreferrer">Docs</a></p>
      </section>
    </div>
  );
}

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className={`kpi ${accent ? 'accent' : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

export { Kpi };
