#!/usr/bin/env node
// Builds src/kb/field-catalog.json from the official Cortex Marketplace modeling rules
// (github.com/demisto/content, MIT license): Packs/*/ModelingRules/*/*.xif + *_schema.json.
//
// For every dataset it traces which raw columns feed which XDM fields, then tags each raw column:
//   required    – feeds a stitching field (IP/port/protocol, user, host, event type/outcome) or a
//                 mandatory XDM field of a network or authentication story (docs: "How to map
//                 network events for analytics" / "How to map authentication events for analytics")
//   recommended – feeds any other XDM field
//   unmodeled   – present in the dataset schema but not read by the data model
//
// Usage: node scripts/build-field-catalog.mjs [path-to-content-checkout]
// Without a path it does a shallow sparse clone of demisto/content into a temp folder (needs git).

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORY_RULES, STITCH_FIELDS, STORY_FIELDS } from './catalog-categories.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src', 'kb', 'field-catalog.json');

function checkout() {
  if (process.argv[2]) return process.argv[2];
  const dir = join(mkdtempSync(join(tmpdir(), 'content-')), 'content');
  const git = (args, cwd) => execFileSync('git', args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
  git(['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', 'https://github.com/demisto/content', dir]);
  git(['sparse-checkout', 'set', '--no-cone', '/Packs/*/ModelingRules/**', '/Packs/*/pack_metadata.json'], dir);
  git(['checkout'], dir);
  return dir;
}

// ---------- XIF parsing ----------
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');
const stripStrings = (s) => s.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''");

function splitTop(s, sep) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

const KEYWORDS = new Set(['null', 'true', 'false', 'and', 'or', 'not', 'contains', 'incidr', 'incidr6', 'XDM_CONST']);
const IDENT = /(?<![\w.$])([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?!\s*\()/g;

function parseXif(text) {
  // Keep [MODEL/RULE] headers readable, then remove comments and string contents.
  const t = stripStrings(stripComments(text.replace(/\[(MODEL|RULE):([^\]]*)\]/g, (_, k, h) => `[${k}:${h.replace(/"/g, '')}]`)));
  const parts = t.split(/\[(MODEL|RULE):([^\]]*)\]/);
  const rules = {};
  const models = [];
  for (let i = 1; i < parts.length; i += 3) {
    const [kind, hdr, body] = [parts[i], parts[i + 1], parts[i + 2]];
    if (kind === 'RULE') rules[hdr.trim().replace(/;$/, '')] = body;
    else models.push({ datasets: [...hdr.matchAll(/dataset\s*=\s*([\w]+)/g)].map((m) => m[1]), body });
  }
  return models.map(({ datasets, body }) => {
    const deps = new Map();
    const walk = (b, seen = new Set()) => {
      for (const stage of splitTop(b, '|')) {
        const st = stage.trim();
        const call = st.match(/^call\s+(\w+)/);
        if (call) { if (rules[call[1]] && !seen.has(call[1])) { seen.add(call[1]); walk(rules[call[1]], seen); } continue; }
        if (!/^alter\b/.test(st)) continue;
        for (const asg of splitTop(st.slice(5), ',')) {
          const eq = asg.indexOf('=');
          if (eq < 0) continue;
          const lhs = asg.slice(0, eq).trim();
          if (!/^[\w.]+$/.test(lhs)) continue;
          const ids = new Set([...asg.slice(eq + 1).matchAll(IDENT)].map((m) => m[1]).filter((x) => !KEYWORDS.has(x) && !x.startsWith('XDM_CONST')));
          if (!deps.has(lhs)) deps.set(lhs, new Set());
          ids.forEach((x) => deps.get(lhs).add(x));
        }
      }
    };
    walk(body);
    return { datasets, deps };
  });
}

function trace(deps, cols) {
  const memo = new Map();
  const resolve = (f, stack = new Set()) => {
    if (memo.has(f)) return memo.get(f);
    if (stack.has(f)) return new Set();
    stack.add(f);
    const out = new Set();
    for (const x of deps.get(f) ?? []) {
      const base = x.split('.')[0];
      if (cols.has(x)) out.add(x);
      else if (cols.has(base)) out.add(base);
      if (deps.has(x) && x !== f) resolve(x, stack).forEach((c) => out.add(c));
    }
    stack.delete(f);
    memo.set(f, out);
    return out;
  };
  const xdmToRaw = {};
  for (const f of deps.keys()) if (f.startsWith('xdm.')) xdmToRaw[f] = [...resolve(f)];
  return xdmToRaw;
}

// ---------- build ----------
const content = checkout();
const packsDir = join(content, 'Packs');
const byDataset = new Map();

for (const pack of readdirSync(packsDir)) {
  const mrDir = join(packsDir, pack, 'ModelingRules');
  if (!existsSync(mrDir)) continue;
  let packName = pack;
  try { packName = JSON.parse(readFileSync(join(packsDir, pack, 'pack_metadata.json'), 'utf8')).name || pack; } catch { /* keep folder name */ }
  for (const ver of readdirSync(mrDir)) {
    const d = join(mrDir, ver);
    let files;
    try { files = readdirSync(d); } catch { continue; }
    const xif = files.find((f) => f.endsWith('.xif'));
    const schemaFile = files.find((f) => f.endsWith('_schema.json'));
    if (!xif || !schemaFile) continue;
    let schema;
    try { schema = JSON.parse(readFileSync(join(d, schemaFile), 'utf8')); } catch { continue; }
    for (const m of parseXif(readFileSync(join(d, xif), 'utf8'))) {
      for (const ds of m.datasets) {
        const cols = new Set(Object.keys(schema[ds] ?? {}));
        if (!cols.size) continue;
        const prev = byDataset.get(ds);
        if (prev && prev.version.localeCompare(ver, undefined, { numeric: true }) >= 0) continue;
        byDataset.set(ds, { dataset: ds, pack, packName, version: ver, cols, xdmToRaw: trace(m.deps, cols) });
      }
    }
  }
}

const SYSTEM = new Set(['_id', '_time', '_insert_time', '_raw_log', '_vendor', '_product', '_tag', '_reception_time', '_collector_name', '_collector_type', '_collector_id', '_collector_ip', '_final_reporting_device_ip', '_final_reporting_device_name', '_reporting_device_ip', '_reporting_device_name']);

function categorize(e) {
  const key = `${e.pack} ${e.packName} ${e.dataset}`.toLowerCase();
  return CATEGORY_RULES.find((r) => r.match.test(key)) ?? null;
}

// Locale-independent ordering, so local and CI builds produce identical files.
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const TIER = { required: 'req', recommended: 'rec', unmodeled: 'un' };
const sources = [];
for (const e of [...byDataset.values()].sort((a, b) => cmp(a.packName.toLowerCase(), b.packName.toLowerCase()) || cmp(a.dataset, b.dataset))) {
  const cat = categorize(e);
  const stories = cat?.stories ?? [];
  const mandatory = new Set([...stories.flatMap((s) => STORY_FIELDS[s]), ...STITCH_FIELDS]);
  const fields = {};
  for (const c of e.cols) {
    if (SYSTEM.has(c.toLowerCase())) continue;
    fields[c] = { tier: 'unmodeled', xdm: [] };
  }
  for (const [x, raws] of Object.entries(e.xdmToRaw)) {
    for (const r of raws) {
      if (!fields[r]) continue;
      fields[r].xdm.push(x);
      if (mandatory.has(x)) fields[r].tier = 'required';
      else if (fields[r].tier === 'unmodeled') fields[r].tier = 'recommended';
    }
  }
  const nonSystem = Object.keys(fields);
  const [vendor, ...rest] = e.dataset.replace(/_raw$/, '').split('_');
  sources.push({
    id: e.dataset,
    name: e.packName,
    pack: e.pack,
    dataset: e.dataset,
    vendor,
    product: rest.join('_'),
    alertSources: cat?.alertSources ?? [],
    stories,
    rawOnly: nonSystem.length === 0, // modeled straight from _raw_log: field drops can't be applied
    fields: Object.fromEntries(Object.entries(fields).sort(([a], [b]) => cmp(a.toLowerCase(), b.toLowerCase()) || cmp(a, b)).map(([k, v]) => [k, { t: TIER[v.tier], x: [...new Set(v.xdm)].sort() }])),
  });
}

const sha = (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: content }).toString().trim(); } catch { return null; } })();
// Keep the file byte-identical when nothing changed, so the weekly job only commits real changes.
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const same = prev && JSON.stringify(prev.sources) === JSON.stringify(sources);
if (!same) {
  writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), contentCommit: sha, source: 'https://github.com/demisto/content (Packs/*/ModelingRules)', count: sources.length, sources }) + '\n');
}
if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `catalog_changed=${same ? 0 : 1}\n`, { flag: 'a' });
const tally = (t) => sources.reduce((a, s) => a + Object.values(s.fields).filter((f) => f.t === t).length, 0);
console.log(`${same ? 'Unchanged' : 'Wrote'} ${sources.length} datasets to ${OUT}: required ${tally('req')}, recommended ${tally('rec')}, unmodeled ${tally('un')}; linked to the alert reference: ${sources.filter((s) => s.alertSources.length).length}`);
