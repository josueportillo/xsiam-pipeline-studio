import { useState } from 'react';
import type { DataSource, Workspace } from '../lib/types';
import type { SourceAnalysis } from '../lib/calc';
import { fmtGB, fmtNum, fmtPct, workspaceTotals, fmtBytes } from '../lib/calc';
import { DESTINATIONS, VOLUME_QUERY, WARNINGS } from '../kb/xsiam';
import { Kpi } from './SourceEditor';

interface Props {
  ws: Workspace;
  analyses: Map<string, SourceAnalysis>;
  onUpdateSource: (s: DataSource) => void;
  onUpdateWorkspace: (p: Partial<Workspace>) => void;
  onOpenSource: (id: string) => void;
}

export function Dashboard({ ws, analyses, onUpdateSource, onUpdateWorkspace, onOpenSource }: Props) {
  const t = workspaceTotals(ws, analyses);
  const [copied, setCopied] = useState(false);
  const maxGB = Math.max(0.0001, ...ws.sources.map((s) => analyses.get(s.id)?.dailyGB ?? 0));
  const money = (gb: number) => (ws.costPerGB ? `${(gb * ws.costPerGB).toLocaleString(undefined, { maximumFractionDigits: 0 })} ${ws.currency}` : '');

  return (
    <div className="editor">
      <section className="kpis">
        <Kpi label="Raw volume" value={`${fmtGB(t.dailyGB)}/day`} sub={`${fmtGB(t.dailyGB * 30)}/month`} />
        <Kpi label="Ingested after pipeline" value={`${fmtGB(t.ingestedGBday)}/day`} sub={`${fmtGB(t.ingestedGBday * 30)}/month`} />
        <Kpi label="Saved (Data Pipeline volume)" value={`${fmtGB(t.savedGBday)}/day`} sub={`${fmtGB(t.savedGBday * 30)}/month${ws.costPerGB ? ' · ' + money(t.savedGBday) + '/day' : ''}`} accent />
        <Kpi label="Overall reduction" value={fmtPct(t.reduction)} accent />
        <Kpi label="Filtered fields" value={`${fmtGB(t.removedFieldsGBday)}/day`} />
        <Kpi label="Dropped events + sampling" value={`${fmtGB(t.droppedEventsGBday + t.samplingGBday)}/day`} />
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Savings by data source</h3>
          <div className="row small">
            <label className="inline-label">Cost per GB (optional)
              <input type="number" min={0} step="0.01" style={{ width: 90 }} value={ws.costPerGB || ''} onChange={(e) => onUpdateWorkspace({ costPerGB: Number(e.target.value) })} />
              <input style={{ width: 60 }} value={ws.currency} onChange={(e) => onUpdateWorkspace({ currency: e.target.value })} />
            </label>
          </div>
        </div>
        <table className="tbl">
          <thead>
            <tr>
              <th>Data source</th><th>Destination</th><th>Volume</th><th>Avg event</th><th>Raw GB/day</th><th>Saved GB/day</th><th>Reduction</th><th style={{ width: '24%' }}>Ingested vs saved</th>
            </tr>
          </thead>
          <tbody>
            {ws.sources.map((s) => {
              const a = analyses.get(s.id);
              if (!a) return null;
              const dest = DESTINATIONS.find((d) => d.id === s.destination);
              return (
                <tr key={s.id}>
                  <td><a onClick={() => onOpenSource(s.id)}>{s.name}</a><div className="muted small">{s.vendor} / {s.product}</div></td>
                  <td>{dest ? <span className="pill" style={{ borderColor: dest.color, color: dest.color }}>{dest.short}</span> : <span className="muted">unassigned</span>}</td>
                  <td>
                    <div className="row">
                      <input type="number" min={0} style={{ width: 90 }} value={s.volume.value || ''} onChange={(e) => onUpdateSource({ ...s, volume: { ...s.volume, value: Number(e.target.value) } })} />
                      <select value={s.volume.unit} onChange={(e) => onUpdateSource({ ...s, volume: { ...s.volume, unit: e.target.value as 'gbday' | 'eps' } })}>
                        <option value="gbday">GB/day</option><option value="eps">EPS</option>
                      </select>
                    </div>
                    <div className="muted small">{s.volume.unit === 'gbday' ? `≈ ${fmtNum(a.dailyEps)} EPS` : `≈ ${fmtGB(a.dailyGB)}/day`}</div>
                  </td>
                  <td>{fmtBytes(a.avgEventBefore)} → {fmtBytes(a.avgEventAfter)}</td>
                  <td>{fmtGB(a.dailyGB)}</td>
                  <td className="accent"><b>{fmtGB(a.savedGBday)}</b>{ws.costPerGB > 0 && <div className="muted small">{money(a.savedGBday)}/day</div>}</td>
                  <td>{fmtPct(a.reduction)}</td>
                  <td>
                    <div className="stack" style={{ width: `${(a.dailyGB / maxGB) * 100}%` }}>
                      <span className="st-in" style={{ flex: a.ingestedGBday || 0.0001 }} title={`Ingested ${fmtGB(a.ingestedGBday)}`} />
                      <span className="st-saved" style={{ flex: a.savedGBday || 0.0001 }} title={`Saved ${fmtGB(a.savedGBday)}`} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td>Total</td><td /><td /><td /><td>{fmtGB(t.dailyGB)}</td><td className="accent"><b>{fmtGB(t.savedGBday)}</b></td><td>{fmtPct(t.reduction)}</td><td /></tr>
          </tfoot>
        </table>
        {ws.sources.length === 0 && <p className="muted">No data sources yet. Add one in the Data sources tab.</p>}
        <div className="legend small"><span className="lg st-in" /> Ingested <span className="lg st-saved" /> Saved by the pipeline</div>
      </section>

      <section className="grid-2">
        <div className="card">
          <h3>By destination (GB/day after pipeline)</h3>
          {Object.entries(t.byDestination).map(([d, v]) => {
            const dest = DESTINATIONS.find((x) => x.id === d);
            return (
              <div key={d} className="dest-row">
                <span className="pill" style={{ borderColor: dest?.color ?? '#888', color: dest?.color ?? '#888' }}>{dest?.short ?? 'Unassigned'}</span>
                <span>{fmtGB(v.ingested)} ingested</span>
                <span className="accent">{fmtGB(v.saved)} saved</span>
                <span className="muted">of {fmtGB(v.raw)} raw</span>
              </div>
            );
          })}
          <p className="muted small">Analytics tier minimum is 100 GB/day; the Data Lake add-on minimum is 50 GB/day.</p>
        </div>
        <div className="card">
          <div className="card-head">
            <h3>Measure real volumes in the tenant</h3>
            <button className="btn" onClick={async () => { await navigator.clipboard.writeText(VOLUME_QUERY); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied' : 'Copy XQL'}</button>
          </div>
          <pre className="xql">{VOLUME_QUERY}</pre>
          <p className="muted small">Run in XQL Search to get GB/day and EPS per vendor/product from the metrics_source dataset, then enter the values above.</p>
        </div>
      </section>
      <p className="muted small">{WARNINGS.licensing} Volumes use decimal GB (10^9 bytes). Savings are estimated from the uploaded samples and scale linearly with volume.</p>
    </div>
  );
}
