import { useState } from 'react';
import { DESTINATIONS, DOC_LINKS, KB_VERIFIED_AT, SUPPORTED_FUNCTIONS, SUPPORTED_STAGES, SYSTEM_FIELDS, WARNINGS, PIPELINE_ORDER } from '../kb/xsiam';
import manifest from '../../kb/manifest.json';

const pages = import.meta.glob('../../kb/pages/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export function KnowledgeBase() {
  const names = Object.keys(pages).sort();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="editor">
      <section className="card">
        <h3>Rules the generator follows</h3>
        <p className="muted small">Curated from the Cortex XSIAM documentation. Verified {KB_VERIFIED_AT}. Last docs sync: {manifest.lastSync ?? 'never'}.</p>
        <ul className="kb-list">
          <li><b>Pipeline order:</b> {PIPELINE_ORDER.join(' → ')}</li>
          <li><b>Supported stages:</b> <span className="mono">{SUPPORTED_STAGES.join(', ')}</span> (no <span className="mono">alter</span>; only <span className="mono">fields</span> inside <span className="mono">switch</span>)</li>
          <li><b>System fields that cannot be excluded:</b> <span className="mono">{SYSTEM_FIELDS.join(', ')}, _collector_*</span></li>
          <li><b>Destinations:</b> {DESTINATIONS.map((d) => d.label).join(' · ')}</li>
          {Object.values(WARNINGS).map((w, i) => <li key={i}>{w}</li>)}
          <li><b>Supported functions:</b> <span className="mono small">{SUPPORTED_FUNCTIONS.join(', ')}</span></li>
        </ul>
        <p className="small kb-links">{Object.entries(DOC_LINKS).map(([k, v]) => <a key={k} href={v} target="_blank" rel="noreferrer">{k}</a>)}</p>
      </section>
      <section className="card">
        <h3>Mirrored documentation pages</h3>
        <p className="muted small">Refreshed weekly from the Cortex Documentation Portal MCP by a GitHub Action. Changed pages are committed and a review issue is opened in the repository.</p>
        {names.map((n) => (
          <div key={n} className="kb-page">
            <a onClick={() => setOpen(open === n ? null : n)}>{n.split('/').pop()}</a>
            {open === n && <pre className="kb-md">{pages[n]}</pre>}
          </div>
        ))}
      </section>
    </div>
  );
}
