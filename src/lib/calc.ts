import { parseSample, fieldStats, type ParsedEvent, type FieldStat } from './parse';
import type { DataSource, DropCondition, Workspace } from './types';
import { splitList } from './xql';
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
  after: number; // bytes ingested for this event (0 if dropped)
  droppedByCondition: boolean;
  removedFieldBytes: number;
  raw: string;
}

export interface SourceAnalysis {
  format: string;
  parseErrors: string[];
  events: ParsedEvent[];
  stats: FieldStat[];
  allFields: string[];
  numericFields: Set<string>;
  perEvent: EventResult[];
  eventCount: number;
  beforeBytes: number;
  afterFilterBytes: number; // after drops + field removal
  afterBytes: number; // after sampling
  removedFieldBytes: number; // bytes of filtered fields in kept events
  droppedEventBytes: number;
  droppedEventCount: number;
  savedBytes: number;
  reduction: number; // 0..1
  avgEventBefore: number;
  avgEventAfter: number;
  // daily estimates
  dailyGB: number;
  dailyEps: number;
  savedGBday: number;
  ingestedGBday: number;
  removedFieldsGBday: number;
  droppedEventsGBday: number;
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

export function analyzeSource(src: DataSource): SourceAnalysis {
  const parsed = parseCached(src);
  const events = parsed.events;
  const stats = fieldStats(events).sort((a, b) => b.totalBytes - a.totalBytes);
  const allFields = stats.map((s) => s.name);
  const numericFields = new Set<string>();
  for (const e of events) for (const f of e.fields) if (f.isNumber) numericFields.add(f.name);

  const dropped = new Set(src.droppedFields.filter((f) => !isSystemField(f)));
  const conds = src.conditions.filter((c) => c.field && (c.op === 'is_empty' || c.value.trim()));
  const ratio = Math.min(100, Math.max(1, src.samplingRatio || 100)) / 100;

  let beforeBytes = 0, afterFilterBytes = 0, removedFieldBytes = 0, droppedEventBytes = 0, droppedEventCount = 0;
  const perEvent: EventResult[] = events.map((e) => {
    beforeBytes += e.rawBytes;
    const isDropped = conds.some((c) => matches(e, c));
    if (isDropped) {
      droppedEventBytes += e.rawBytes;
      droppedEventCount++;
      return { index: e.index, before: e.rawBytes, after: 0, droppedByCondition: true, removedFieldBytes: 0, raw: e.raw };
    }
    const removed = Math.min(e.rawBytes, e.fields.filter((f) => dropped.has(f.name)).reduce((a, f) => a + f.bytes, 0));
    removedFieldBytes += removed;
    afterFilterBytes += e.rawBytes - removed;
    return { index: e.index, before: e.rawBytes, after: e.rawBytes - removed, droppedByCondition: false, removedFieldBytes: removed, raw: e.raw };
  });

  const afterBytes = afterFilterBytes * ratio;
  const savedBytes = beforeBytes - afterBytes;
  const reduction = beforeBytes ? savedBytes / beforeBytes : 0;
  const n = events.length;
  const avgEventBefore = n ? beforeBytes / n : 0;
  const avgEventAfter = n ? afterBytes / n : 0;

  let dailyGB = 0, dailyEps = 0;
  if (src.volume.unit === 'gbday') {
    dailyGB = src.volume.value || 0;
    dailyEps = avgEventBefore ? (dailyGB * BYTES_PER_GB) / avgEventBefore / 86400 : 0;
  } else {
    dailyEps = src.volume.value || 0;
    dailyGB = (dailyEps * 86400 * avgEventBefore) / BYTES_PER_GB;
  }
  const share = (b: number) => (beforeBytes ? (dailyGB * b) / beforeBytes : 0);
  const samplingBytes = afterFilterBytes - afterBytes;

  return {
    format: parsed.format,
    parseErrors: parsed.errors,
    events,
    stats,
    allFields,
    numericFields,
    perEvent,
    eventCount: n,
    beforeBytes,
    afterFilterBytes,
    afterBytes,
    removedFieldBytes,
    droppedEventBytes,
    droppedEventCount,
    savedBytes,
    reduction,
    avgEventBefore,
    avgEventAfter,
    dailyGB,
    dailyEps,
    savedGBday: dailyGB * reduction,
    ingestedGBday: dailyGB * (1 - reduction),
    removedFieldsGBday: share(removedFieldBytes),
    droppedEventsGBday: share(droppedEventBytes),
    samplingGBday: share(samplingBytes),
  };
}

export interface WorkspaceTotals {
  dailyGB: number;
  savedGBday: number;
  ingestedGBday: number;
  reduction: number;
  byDestination: Record<string, { ingested: number; saved: number; raw: number }>;
  removedFieldsGBday: number;
  droppedEventsGBday: number;
  samplingGBday: number;
}

export function workspaceTotals(ws: Workspace, analyses: Map<string, SourceAnalysis>): WorkspaceTotals {
  const t: WorkspaceTotals = { dailyGB: 0, savedGBday: 0, ingestedGBday: 0, reduction: 0, byDestination: {}, removedFieldsGBday: 0, droppedEventsGBday: 0, samplingGBday: 0 };
  for (const s of ws.sources) {
    const a = analyses.get(s.id);
    if (!a) continue;
    t.dailyGB += a.dailyGB;
    t.savedGBday += a.savedGBday;
    t.ingestedGBday += a.ingestedGBday;
    t.removedFieldsGBday += a.removedFieldsGBday;
    t.droppedEventsGBday += a.droppedEventsGBday;
    t.samplingGBday += a.samplingGBday;
    const d = s.destination || 'unassigned';
    t.byDestination[d] ??= { ingested: 0, saved: 0, raw: 0 };
    t.byDestination[d].ingested += a.ingestedGBday;
    t.byDestination[d].saved += a.savedGBday;
    t.byDestination[d].raw += a.dailyGB;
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
