import { parseSample, fieldStats, type ParsedEvent, type FieldStat } from './parse';
import type { DataSource, DropCondition, Pipeline, Workspace } from './types';
import { splitList, activeConditions } from './xql';
import { isSystemField } from '../kb/xsiam';

export const BYTES_PER_GB = 1e9; // decimal GB, as used by metrics_source conversions in this app

function ipToInt(ip: string): number | null {
  const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const n = m.slice(1).map(Number);
  if (n.some((x) => x > 255)) return null;
  return ((n[0] << 24) >>> 0) + (n[1] << 16) + (n[2] << 8) + n[3];
}

function inCidr(ip: string, cidr: string): boolean {
  const [base, bitsS] = cidr.split('/');
  const a = ipToInt(ip);
  const b = ipToInt(base);
  if (a === null || b === null) return false;
  const bits = bitsS === undefined ? 32 : Number(bitsS);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

const wildcardToRe = (p: string) => new RegExp('^' + p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');

export function matches(e: ParsedEvent, c: DropCondition): boolean {
  const f = e.fields.find((x) => x.name === c.field);
  if (c.op === 'is_empty') return !f || f.value === '';
  if (!f) return false;
  const v = f.value;
  switch (c.op) {
    case 'eq': return c.value.includes('*') ? wildcardToRe(c.value).test(v) : v === c.value;
    case 'neq': return !(c.value.includes('*') ? wildcardToRe(c.value).test(v) : v === c.value);
    case 'contains': return v.includes(c.value);
    case 'not_contains': return !v.includes(c.value);
    case 'in': return splitList(c.value).some((p) => (p.includes('*') ? wildcardToRe(p).test(v) : p === v));
    case 'regex': try { return new RegExp(c.value).test(v); } catch { return false; }
    case 'incidr': return splitList(c.value).some((cidr) => inCidr(v, cidr));
  }
}

export interface EventResult {
  index: number;
  before: number;
  after: number; // bytes ingested for this event by this pipeline (0 if filtered out)
  filteredOut: boolean;
  removedFieldBytes: number;
  raw: string;
}

export interface PipelineAnalysis {
  pipeline: Pipeline;
  perEvent: EventResult[];
  keptEvents: number;
  afterFilterBytes: number;
  afterBytes: number; // after sampling
  removedFieldBytes: number; // bytes of filtered fields in kept events
  filteredEventBytes: number;
  share: number; // afterBytes / source raw bytes
  ingestedGBday: number;
  removedFieldsGBday: number;
  samplingGBday: number;
}

export interface SourceAnalysis {
  format: string;
  parseErrors: string[];
  events: ParsedEvent[];
  stats: FieldStat[];
  allFields: string[];
  numericFields: Set<string>;
  pipelines: PipelineAnalysis[];
  eventCount: number;
  beforeBytes: number;
  ingestedBytes: number; // sum over pipelines (duplicates count twice)
  analyticsBytes: number;
  lakeBytes: number;
  unassignedBytes: number;
  droppedBytes: number; // raw - ingested, floored at 0
  removedFieldBytes: number;
  orphanEvents: number; // kept by no pipeline (fully dropped)
  orphanBytes: number;
  duplicatedEvents: number; // kept by two or more pipelines
  savedBytes: number; // per the savings model (drop only, or drop + Data Lake)
  reduction: number; // savedBytes / beforeBytes
  avgEventBefore: number;
  avgEventAfter: number; // ingested bytes per raw event
  // daily estimates
  dailyGB: number;
  dailyEps: number;
  analyticsGBday: number;
  lakeGBday: number;
  unassignedGBday: number;
  ingestedGBday: number;
  droppedGBday: number;
  savedGBday: number;
  removedFieldsGBday: number;
  orphanGBday: number;
  samplingGBday: number;
}

const cache = new Map<string, { sample: string; format: string; res: ReturnType<typeof parseSample> }>();
function parseCached(src: DataSource) {
  const c = cache.get(src.id);
  if (c && c.sample === src.sample && c.format === src.format) return c.res;
  const res = parseSample(src.sample, src.format);
  cache.set(src.id, { sample: src.sample, format: src.format, res });
  return res;
}

export function keeps(e: ParsedEvent, p: Pipeline): boolean {
  const conds = activeConditions(p);
  if (!conds.length) return true;
  const any = conds.some((c) => matches(e, c));
  return p.conditionMode === 'keep' ? any : !any;
}

export function analyzeSource(src: DataSource, countLakeAsSavings = false): SourceAnalysis {
  const parsed = parseCached(src);
  const events = parsed.events;
  const stats = fieldStats(events).sort((a, b) => b.totalBytes - a.totalBytes);
  const allFields = stats.map((s) => s.name);
  const numericFields = new Set<string>();
  for (const e of events) for (const f of e.fields) if (f.isNumber) numericFields.add(f.name);
  const n = events.length;
  const beforeBytes = events.reduce((a, e) => a + e.rawBytes, 0);

  let dailyGB = 0, dailyEps = 0;
  const avgEventBefore = n ? beforeBytes / n : 0;
  if (src.volume.unit === 'gbday') {
    dailyGB = src.volume.value || 0;
    dailyEps = avgEventBefore ? (dailyGB * BYTES_PER_GB) / avgEventBefore / 86400 : 0;
  } else {
    dailyEps = src.volume.value || 0;
    dailyGB = (dailyEps * 86400 * avgEventBefore) / BYTES_PER_GB;
  }
  const toDay = (b: number) => (beforeBytes ? (dailyGB * b) / beforeBytes : 0);

  const keptBy = new Array(n).fill(0);
  const pipelines: PipelineAnalysis[] = src.pipelines.map((p) => {
    const dropped = new Set(p.droppedFields.filter((f) => !isSystemField(f)));
    const ratio = Math.min(100, Math.max(1, p.samplingRatio || 100)) / 100;
    let afterFilterBytes = 0, removedFieldBytes = 0, filteredEventBytes = 0, keptEvents = 0;
    const perEvent: EventResult[] = events.map((e, i) => {
      if (!keeps(e, p)) {
        filteredEventBytes += e.rawBytes;
        return { index: e.index, before: e.rawBytes, after: 0, filteredOut: true, removedFieldBytes: 0, raw: e.raw };
      }
      keptBy[i]++;
      keptEvents++;
      const removed = Math.min(e.rawBytes, e.fields.filter((f) => dropped.has(f.name)).reduce((a, f) => a + f.bytes, 0));
      removedFieldBytes += removed;
      afterFilterBytes += e.rawBytes - removed;
      return { index: e.index, before: e.rawBytes, after: e.rawBytes - removed, filteredOut: false, removedFieldBytes: removed, raw: e.raw };
    });
    const afterBytes = afterFilterBytes * ratio;
    return {
      pipeline: p, perEvent, keptEvents, afterFilterBytes, afterBytes, removedFieldBytes, filteredEventBytes,
      share: beforeBytes ? afterBytes / beforeBytes : 0,
      ingestedGBday: toDay(afterBytes),
      removedFieldsGBday: toDay(removedFieldBytes * ratio),
      samplingGBday: toDay(afterFilterBytes - afterBytes),
    };
  });

  const sumBy = (pred: (p: Pipeline) => boolean) => pipelines.filter((x) => pred(x.pipeline)).reduce((a, x) => a + x.afterBytes, 0);
  const analyticsBytes = sumBy((p) => p.destination === 'analytics');
  const lakeBytes = sumBy((p) => p.destination === 'datalake');
  const unassignedBytes = sumBy((p) => !p.destination);
  const ingestedBytes = analyticsBytes + lakeBytes + unassignedBytes;
  const droppedBytes = Math.max(0, beforeBytes - ingestedBytes);
  const savedBytes = Math.min(beforeBytes, droppedBytes + (countLakeAsSavings ? lakeBytes : 0));
  let orphanEvents = 0, orphanBytes = 0, duplicatedEvents = 0;
  events.forEach((e, i) => {
    if (keptBy[i] === 0) { orphanEvents++; orphanBytes += e.rawBytes; }
    if (keptBy[i] > 1) duplicatedEvents++;
  });
  const removedFieldBytes = pipelines.reduce((a, x) => a + x.removedFieldBytes, 0);
  const reduction = beforeBytes ? savedBytes / beforeBytes : 0;

  return {
    format: parsed.format,
    parseErrors: parsed.errors,
    events, stats, allFields, numericFields, pipelines,
    eventCount: n,
    beforeBytes, ingestedBytes, analyticsBytes, lakeBytes, unassignedBytes, droppedBytes, removedFieldBytes,
    orphanEvents, orphanBytes, duplicatedEvents, savedBytes, reduction,
    avgEventBefore,
    avgEventAfter: n ? ingestedBytes / n : 0,
    dailyGB, dailyEps,
    analyticsGBday: toDay(analyticsBytes),
    lakeGBday: toDay(lakeBytes),
    unassignedGBday: toDay(unassignedBytes),
    ingestedGBday: toDay(ingestedBytes),
    droppedGBday: toDay(droppedBytes),
    savedGBday: toDay(savedBytes),
    removedFieldsGBday: pipelines.reduce((a, x) => a + x.removedFieldsGBday, 0),
    orphanGBday: toDay(orphanBytes),
    samplingGBday: pipelines.reduce((a, x) => a + x.samplingGBday, 0),
  };
}

export interface WorkspaceTotals {
  dailyGB: number;
  analyticsGBday: number;
  lakeGBday: number;
  unassignedGBday: number;
  ingestedGBday: number;
  droppedGBday: number;
  savedGBday: number;
  reduction: number;
  removedFieldsGBday: number;
  orphanGBday: number;
  samplingGBday: number;
}

export function workspaceTotals(ws: Workspace, analyses: Map<string, SourceAnalysis>): WorkspaceTotals {
  const t: WorkspaceTotals = { dailyGB: 0, analyticsGBday: 0, lakeGBday: 0, unassignedGBday: 0, ingestedGBday: 0, droppedGBday: 0, savedGBday: 0, reduction: 0, removedFieldsGBday: 0, orphanGBday: 0, samplingGBday: 0 };
  for (const s of ws.sources) {
    const a = analyses.get(s.id);
    if (!a) continue;
    (Object.keys(t) as (keyof WorkspaceTotals)[]).forEach((k) => { if (k !== 'reduction') t[k] += a[k]; });
  }
  t.reduction = t.dailyGB ? t.savedGBday / t.dailyGB : 0;
  return t;
}

export function fmtBytes(b: number): string {
  if (b < 1000) return `${Math.round(b)} B`;
  if (b < 1e6) return `${(b / 1e3).toFixed(1)} KB`;
  if (b < 1e9) return `${(b / 1e6).toFixed(2)} MB`;
  return `${(b / 1e9).toFixed(2)} GB`;
}
export const fmtGB = (g: number) => (g >= 100 ? g.toFixed(0) : g >= 10 ? g.toFixed(1) : g.toFixed(2)) + ' GB';
export const fmtPct = (r: number) => (r * 100).toFixed(1) + '%';
export const fmtNum = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 });
