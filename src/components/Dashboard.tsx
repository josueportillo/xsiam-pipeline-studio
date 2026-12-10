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

const color = (d: string) => DESTINATIONS.find((x) => x.id === d)?.color ?? '#94a3b8';

export function Dashboard({ ws, analyses, onUpdateSource, onUpdateWorkspace, onOpenSource }: Props) {
  const t = workspaceTotals(ws, analyses);
  const [copied, setCopied] = useState(false);
  const maxGB = Math.max(0.0001, ...ws.sources.map((s) => analyses.get(s.id)?.dailyGB ?? 0));
  const money = (gb: number) => (ws.costPerGB ? `${(gb * ws.costPerGB).toLocaleString(undefined, { maximumFractionDigits: 0 })} ${ws.currency}` : '');
  const savingsLabel = ws.countLakeAsSavings ? 'Savings (dropped + Data Lake)' : 'Savings (dropped only)';

  return (
    <div className="editor">
      <section className="kpis">
        <Kpi label="Raw volume" value={`${fmtGB(t.dailyGB)}/day`} sub={`${fmtGB(t.dailyGB * 30)}/month`} />
        <Kpi label="To Analytics" value={`${fmtGB(t.analyticsGBday)}/day`} sub={`${fmtGB(t.analyticsGBday * 30)}/month`} />
        <Kpi label="To Data Lake" value={`${fmtGB(t.lakeGBday)}/day`} sub={`${fmtGB(t.lakeGBday * 30)}/month`} />
        <Kpi label="Dropped before ingestion" value={`${fmtGB(t.droppedGBday)}/day`} sub={`fields ${fmtGB(t.removedFieldsGBday)} · sampling ${fmtGB(t.samplingGBday)}`} />
        <Kpi label={savingsLabel} value={`${fmtGB(t.savedGBday)}/day`} sub={`${fmtGB(t.savedGBday * 30)}/month${ws.costPerGB ? ' · ' + money(t.savedGBday) + '/day' : ''}`} accent />
        <Kpi label="Overall reduction" value={fmtPct(t.reduction)} accent />
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Volume split by data source</h3>
          <div className="row small">
            <label className="toggle" title={WARNINGS.licensing}>
              <input type="checkbox" checked={ws.countLakeAsSavings} onChange={(e) => onUpdateWorkspace({ countLakeAsSavings: e.target.checked })} />
              Count Data Lake routing as Data Pipeline savings
            </label>
            <label className="inline-label">Cost per GB (optional)
              <input type="number" min={0} step="0.01" style={{ width: 90 }} value={ws.costPerGB || ''} onChange={(e) => onUpdateWorkspace({ costPerGB: Number(e.target.value) })} />
              <input style={{ width: 60 }} value={ws.currency} onChange={(e) => onUpdateWorkspace({ currency: e.target.value })} />
            </label>
          </div>
        </div>
        <div className="tbl-wrap"><table className="tbl">
          <thead>
            <tr>
              <th>Data source</th><th>Pipelines</th><th>Raw volume</th><th>Avg event</th><th>Analytics</th><th>Data Lake</th><th>Dropped</th><th>Savings</th><th style={{ width: '18%' }}>Split</th>
            </tr>
          </thead>
          <tbody>
            {ws.sources.map((s) => {
              const a = analyses.get(s.id);
              if (!a) return null;
              return (
                <tr key={s.id}>
                  <td><a onClick={() => onOpenSource(s.id)}>{s.name}</a><div className="muted small">{s.vendor} / {s.product}</div></td>
                  <td>
                    {s.pipelines.map((p) => (
                      <div key={p.id} className="small"><span className="dot" style={{ background: color(p.destination) }} />{p.name}</div>
                    ))}
                    {a.duplicatedEvents > 0 && <div className="warn small">⚠ overlap</div>}
                  </td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <input type="number" min={0} style={{ width: 80 }} value={s.volume.value || ''} onChange={(e) => onUpdateSource({ ...s, volume: { ...s.volume, value: Number(e.target.value) } })} />
                      <select value={s.volume.unit} onChange={(e) => onUpdateSource({ ...s, volume: { ...s.volume, unit: e.target.value as 'gbday' | 'eps' } })}>
                        <option value="gbday">GB/day</option><option value="eps">EPS</option>
                      </select>
                    </div>
                    <div className="muted small">{s.volume.unit === 'gbday' ? `≈ ${fmtNum(a.dailyEps)} EPS` : `≈ ${fmtGB(a.dailyGB)}/day`}</div>
                  </td>
                  <td>{fmtBytes(a.avgEventBefore)} → {fmtBytes(a.avgEventAfter)}</td>
                  <td>{fmtGB(a.analyticsGBday)}</td>
                  <td>{fmtGB(a.lakeGBday)}</td>
                  <td>{fmtGB(a.droppedGBday)}</td>
                  <td className="accent"><b>{fmtGB(a.savedGBday)}</b> <span className="small">({fmtPct(a.reduction)})</span>{ws.costPerGB > 0 && <div className="muted small">{money(a.savedGBday)}/day</div>}</td>
                  <td>
                    <div className="stack" style={{ width: `${Math.max(4, (a.dailyGB / maxGB) * 100)}%` }}>
                      <span className="st-an" style={{ flex: a.analyticsGBday }} title={`Analytics ${fmtGB(a.analyticsGBday)}`} />
                      <span className="st-lake" style={{ flex: a.lakeGBday }} title={`Data Lake ${fmtGB(a.lakeGBday)}`} />
                      <span style={{ flex: a.unassignedGBday, background: '#94a3b8' }} title={`No tier ${fmtGB(a.unassignedGBday)}`} />
                      <span className="st-drop" style={{ flex: a.droppedGBday }} title={`Dropped ${fmtGB(a.droppedGBday)}`} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td>Total</td><td /><td>{fmtGB(t.dailyGB)}</td><td /><td>{fmtGB(t.analyticsGBday)}</td><td>{fmtGB(t.lakeGBday)}</td><td>{fmtGB(t.droppedGBday)}</td><td className="accent"><b>{fmtGB(t.savedGBday)}</b> ({fmtPct(t.reduction)})</td><td /></tr>
          </tfoot>
        </table></div>
        {ws.sources.length === 0 && <p className="muted">No data sources yet. Add one in the Data sources tab.</p>}
        <div className="legend small"><span className="lg st-an" /> Analytics <span className="lg st-lake" /> Data Lake <span className="lg st-drop" /> Dropped</div>
      </section>

      <section className="grid-2">
        <div className="card">
          <h3>Tier totals (GB/day after pipelines)</h3>
          <div className="dest-row"><span className="pill" style={{ borderColor: color('analytics'), color: color('analytics') }}>Analytics</span><span>{fmtGB(t.analyticsGBday)}/day</span><span className="muted">{fmtGB(t.analyticsGBday * 30)}/month</span><span className="muted small">minimum 100 GB/day</span></div>
          <div className="dest-row"><span className="pill" style={{ borderColor: color('datalake'), color: color('datalake') }}>Data Lake</span><span>{fmtGB(t.lakeGBday)}/day</span><span className="muted">{fmtGB(t.lakeGBday * 30)}/month</span><span className="muted small">add-on minimum 50 GB/day</span></div>
          {t.unassignedGBday > 0 && <div className="dest-row"><span className="pill">No tier</span><span>{fmtGB(t.unassignedGBday)}/day</span><span className="warn small">assign a destination</span><span /></div>}
          <div className="dest-row"><span className="pill" style={{ borderColor: '#f59e0b', color: '#f59e0b' }}>Dropped</span><span>{fmtGB(t.droppedGBday)}/day</span><span className="muted">{fmtGB(t.droppedGBday * 30)}/month</span><span /></div>
          <p className="muted small">{WARNINGS.licensing}</p>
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
      <p className="muted small">Volumes use decimal GB (10^9 bytes). The split is estimated from the uploaded samples and scales linearly with volume. Each pipeline is assumed to receive the full stream of its source.</p>
    </div>
  );
}
