#!/usr/bin/env node
// Refreshes the knowledge base in /kb from the Cortex Documentation Portal MCP server.
// - Fetches every page listed in kb/manifest.json with the MCP `getPage` tool.
// - Runs the watch searches with `searchDocumentation` and reports pages that are not tracked yet.
// - Mirrors the Analytics alerts reference (alerts per data source) into kb/alert-reference.json.
// - Writes kb/pages/*.md, updates hashes in kb/manifest.json and writes kb/CHANGES.md.
// Usage: node scripts/refresh-kb.mjs   (no dependencies, Node 20+)

import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'kb', 'manifest.json');
const PAGES_DIR = join(ROOT, 'kb', 'pages');
const ALERTS_INDEX = 'https://cortex-docs.paloaltonetworks.com/analytics-alerts/alerts-by-data-source';
const ENDPOINT = process.env.CORTEX_DOCS_MCP_URL || 'https://cortex-docs.paloaltonetworks.com/~gitbook/mcp';

let sessionId = null;
let nextId = 1;

async function rpc(method, params, { notify = false } = {}) {
  const body = { jsonrpc: '2.0', method, params };
  if (!notify) body.id = nextId++;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  const res = await fetch(ENDPOINT, { method: 'POST', headers, body: JSON.stringify(body) });
  const sid = res.headers.get('mcp-session-id');
  if (sid) sessionId = sid;
  if (notify) return null;
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status} ${await res.text()}`);
  const type = res.headers.get('content-type') || '';
  let msg;
  if (type.includes('text/event-stream')) {
    const text = await res.text();
    const events = text.split(/\r?\n\r?\n/).map((blk) => blk.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')).filter(Boolean);
    for (const e of events) {
      try { const j = JSON.parse(e); if (j.id === body.id) { msg = j; break; } } catch { /* skip */ }
    }
  } else {
    msg = await res.json();
  }
  if (!msg) throw new Error(`${method}: no response`);
  if (msg.error) throw new Error(`${method}: ${JSON.stringify(msg.error)}`);
  return msg.result;
}

async function callTool(name, args) {
  const r = await rpc('tools/call', { name, arguments: args });
  if (r.isError) throw new Error(`${name} failed: ${JSON.stringify(r.content)}`);
  return (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
}

const sha = (s) => createHash('sha256').update(s).digest('hex');
const slug = (url) => new URL(url).pathname.split('/').filter(Boolean).slice(-2).join('__').replace(/[^a-z0-9_\-]/gi, '-') + '.md';

async function main() {
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
  await mkdir(PAGES_DIR, { recursive: true });

  await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'xsiam-pipeline-studio-kb', version: '1.0.0' } });
  await rpc('notifications/initialized', {}, { notify: true });

  const changed = [];
  const failed = [];
  for (const page of manifest.pages) {
    try {
      const md = await callTool('getPage', { url: page.url });
      const hash = sha(md);
      page.file = page.file || slug(page.url);
      if (hash !== page.sha256) {
        changed.push(page.url);
        page.sha256 = hash;
        page.changedAt = new Date().toISOString();
        await writeFile(join(PAGES_DIR, page.file), `<!-- source: ${page.url} -->\n${md}\n`);
      }
    } catch (e) {
      failed.push(`${page.url}: ${e.message}`);
    }
  }

  const tracked = new Set(manifest.pages.map((p) => p.url));
  const discovered = new Set();
  for (const q of manifest.watchSearches || []) {
    try {
      const text = await callTool('searchDocumentation', { query: q });
      for (const m of text.matchAll(/Link:\s*(https:\/\/cortex-docs\.paloaltonetworks\.com\/cortex-xsiam[^\s#)]+)/g)) {
        if (!tracked.has(m[1])) discovered.add(m[1]);
      }
    } catch (e) {
      failed.push(`search "${q}": ${e.message}`);
    }
  }

  // Analytics alerts reference: which alerts each data source enables (kb/alert-reference.json).
  try {
    const index = await callTool('getPage', { url: ALERTS_INDEX });
    const sources = {};
    for (const m of index.matchAll(/\[([^\]]+)\]\((https:\/\/cortex-docs\.paloaltonetworks\.com\/analytics-alerts\/alerts-by-data-source\/[^)\s]+)\)/g)) {
      const [, name, url] = m;
      try {
        const page = await callTool('getPage', { url });
        const alerts = [...page.matchAll(/\[([^\]]+)\]\((https:\/\/cortex-docs\.paloaltonetworks\.com\/analytics-alerts\/alerts-by-name\/[^)\s]+)\)/g)].map((a) => ({ name: a[1], url: a[2] }));
        sources[name] = { url, alerts };
      } catch (e) {
        failed.push(`alerts for ${name}: ${e.message}`);
      }
    }
    if (Object.keys(sources).length) {
      const file = join(ROOT, 'kb', 'alert-reference.json');
      let prev = null;
      try { prev = JSON.parse(await readFile(file, 'utf8')); } catch { /* first run */ }
      if (!prev || JSON.stringify(prev.sources) !== JSON.stringify(sources)) {
        changed.push(`${ALERTS_INDEX} (alert reference: ${Object.keys(sources).length} data sources)`);
        await writeFile(file, JSON.stringify({ source: ALERTS_INDEX, updatedAt: new Date().toISOString(), sources }, null, 2) + '\n');
      }
    }
  } catch (e) {
    failed.push(`alert reference: ${e.message}`);
  }

  manifest.lastSync = new Date().toISOString();
  manifest.discovered = [...discovered].sort();
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');

  const report = [
    `# Knowledge base refresh ${manifest.lastSync.slice(0, 10)}`,
    '',
    `Changed pages (${changed.length}):`,
    ...changed.map((u) => `- ${u}`),
    '',
    `New related pages not tracked yet (${discovered.size}):`,
    ...[...discovered].map((u) => `- ${u}`),
    '',
    failed.length ? `Failures (${failed.length}):\n${failed.map((f) => `- ${f}`).join('\n')}` : 'No failures.',
    '',
    changed.length ? 'Review src/kb/xsiam.ts against the changed pages and update the curated rules if needed.' : '',
  ].join('\n');
  await writeFile(join(ROOT, 'kb', 'CHANGES.md'), report + '\n');
  console.log(report);
  if (process.env.GITHUB_OUTPUT) {
    await writeFile(process.env.GITHUB_OUTPUT, `changed=${changed.length}\n`, { flag: 'a' });
  }
  if (failed.length === manifest.pages.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
