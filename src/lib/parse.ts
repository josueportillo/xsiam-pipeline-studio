// Parses raw log samples into events with per-field byte contributions.
// Byte contribution = how many bytes of the raw event disappear if that field is removed.

export type LogFormat = 'auto' | 'json' | 'cef' | 'leef' | 'kv' | 'csv' | 'raw';

export interface FieldValue {
  name: string;
  value: string;
  bytes: number;
  isNumber?: boolean;
}

export interface ParsedEvent {
  index: number;
  raw: string;
  rawBytes: number;
  format: Exclude<LogFormat, 'auto'>;
  fields: FieldValue[];
}

const enc = new TextEncoder();
export const byteLen = (s: string) => enc.encode(s).length;

function valueToString(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}

function parseJsonObject(obj: Record<string, unknown>, raw: string, index: number): ParsedEvent {
  const keys = Object.keys(obj);
  const fields = keys.map((k, i) => {
    const piece = JSON.stringify(k) + ':' + JSON.stringify(obj[k]) + (i < keys.length - 1 ? ',' : '');
    return { name: k, value: valueToString(obj[k]), bytes: byteLen(piece), isNumber: typeof obj[k] === 'number' };
  });
  const rawCompact = raw || JSON.stringify(obj);
  return { index, raw: rawCompact, rawBytes: byteLen(rawCompact), format: 'json', fields };
}

// key=value parser that respects quoted values. Used for kv, CEF extension and LEEF.
function parseKvString(s: string, delim: RegExp | string = /\s+/): FieldValue[] {
  const out: FieldValue[] = [];
  if (typeof delim !== 'string') {
    // Space separated: values may contain spaces (CEF style) until the next "key=".
    const re = /([A-Za-z0-9_.\-@:\[\]]+)=("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|.*?)(?=\s+[A-Za-z0-9_.\-@:\[\]]+=|\s*$)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      out.push({ name: m[1], value: v, bytes: byteLen(m[0]) + 1 });
    }
  } else {
    for (const part of s.split(delim)) {
      if (!part) continue;
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      out.push({ name: part.slice(0, eq), value: part.slice(eq + 1), bytes: byteLen(part) + byteLen(delim) });
    }
  }
  return out;
}

function splitPipes(s: string, count: number): string[] {
  // Split on unescaped pipes, at most `count` parts (rest stays in the last part).
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) { cur += c + s[i + 1]; i++; continue; }
    if (c === '|' && parts.length < count - 1) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

const CEF_HEADERS = ['cef_version', 'cef_device_vendor', 'cef_device_product', 'cef_device_version', 'cef_signature_id', 'cef_name', 'cef_severity'];
const LEEF_HEADERS = ['leef_version', 'leef_vendor', 'leef_product', 'leef_product_version', 'leef_event_id'];

function parseCef(line: string, index: number): ParsedEvent {
  const start = line.indexOf('CEF:');
  const prefix = line.slice(0, start);
  const parts = splitPipes(line.slice(start + 4), 8);
  const fields: FieldValue[] = [];
  if (prefix.trim()) fields.push({ name: 'syslog_header', value: prefix.trim(), bytes: byteLen(prefix) });
  CEF_HEADERS.forEach((h, i) => {
    if (parts[i] !== undefined) fields.push({ name: h, value: parts[i], bytes: byteLen(parts[i]) + 1 });
  });
  fields.push(...parseKvString(parts[7] ?? ''));
  return { index, raw: line, rawBytes: byteLen(line), format: 'cef', fields };
}

function parseLeef(line: string, index: number): ParsedEvent {
  const start = line.indexOf('LEEF:');
  const prefix = line.slice(0, start);
  const body = line.slice(start + 5);
  const version = body.split('|')[0];
  const headerCount = version.startsWith('2') ? 6 : 5;
  const parts = splitPipes(body, headerCount + 1);
  const fields: FieldValue[] = [];
  if (prefix.trim()) fields.push({ name: 'syslog_header', value: prefix.trim(), bytes: byteLen(prefix) });
  LEEF_HEADERS.forEach((h, i) => {
    if (parts[i] !== undefined) fields.push({ name: h, value: parts[i], bytes: byteLen(parts[i]) + 1 });
  });
  let delim = '\t';
  if (headerCount === 6 && parts[5]) {
    const d = parts[5];
    delim = d.startsWith('x') || d.startsWith('0x') ? String.fromCharCode(parseInt(d.replace(/^0?x/, ''), 16)) : d;
  }
  const ext = parts[headerCount] ?? '';
  fields.push(...(ext.includes(delim) || delim !== '\t' ? parseKvString(ext, delim) : parseKvString(ext)));
  return { index, raw: line, rawBytes: byteLen(line), format: 'leef', fields };
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

export function detectFormat(text: string): Exclude<LogFormat, 'auto'> {
  const t = text.trim();
  if (!t) return 'raw';
  if (t.startsWith('{') || t.startsWith('[')) return 'json';
  const first = t.split(/\r?\n/)[0];
  if (first.includes('CEF:')) return 'cef';
  if (first.includes('LEEF:')) return 'leef';
  const kvMatches = first.match(/[A-Za-z0-9_.\-]+=/g);
  if (kvMatches && kvMatches.length >= 3) return 'kv';
  if (first.split(',').length >= 3) return 'csv';
  return 'raw';
}

export interface ParseResult {
  format: Exclude<LogFormat, 'auto'>;
  events: ParsedEvent[];
  errors: string[];
}

export function parseSample(text: string, format: LogFormat = 'auto'): ParseResult {
  const fmt = format === 'auto' ? detectFormat(text) : format;
  const errors: string[] = [];
  const events: ParsedEvent[] = [];
  const t = text.trim();
  if (!t) return { format: fmt, events, errors };

  if (fmt === 'json') {
    // Whole-text JSON (array or single object) first, then JSON Lines.
    try {
      const whole = JSON.parse(t);
      const arr = Array.isArray(whole) ? whole : [whole];
      arr.forEach((o, i) => {
        if (o && typeof o === 'object' && !Array.isArray(o)) events.push(parseJsonObject(o, JSON.stringify(o), i));
      });
      return { format: fmt, events, errors };
    } catch { /* fall through to JSONL */ }
    t.split(/\r?\n/).forEach((line, i) => {
      const l = line.trim();
      if (!l) return;
      try {
        const o = JSON.parse(l);
        if (o && typeof o === 'object' && !Array.isArray(o)) events.push(parseJsonObject(o, l, events.length));
      } catch {
        errors.push(`Line ${i + 1}: not valid JSON`);
      }
    });
    return { format: fmt, events, errors };
  }

  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  if (fmt === 'csv') {
    const header = parseCsvLine(lines[0]).map((h) => h.trim());
    lines.slice(1).forEach((line) => {
      const vals = parseCsvLine(line);
      const fields = header.map((h, i) => ({ name: h || `col_${i + 1}`, value: vals[i] ?? '', bytes: byteLen(vals[i] ?? '') + 1 }));
      events.push({ index: events.length, raw: line, rawBytes: byteLen(line), format: 'csv', fields });
    });
    return { format: fmt, events, errors };
  }

  lines.forEach((line) => {
    const i = events.length;
    if (fmt === 'cef') events.push(parseCef(line, i));
    else if (fmt === 'leef') events.push(parseLeef(line, i));
    else if (fmt === 'kv') events.push({ index: i, raw: line, rawBytes: byteLen(line), format: 'kv', fields: parseKvString(line) });
    else events.push({ index: i, raw: line, rawBytes: byteLen(line), format: 'raw', fields: [{ name: '_raw_log', value: line, bytes: byteLen(line) }] });
  });
  return { format: fmt, events, errors };
}

export interface FieldStat {
  name: string;
  presence: number; // events that contain the field
  totalBytes: number;
  avgBytes: number;
  shareOfVolume: number; // 0..1 of total sample bytes
  samples: string[];
}

export function fieldStats(events: ParsedEvent[]): FieldStat[] {
  const total = events.reduce((a, e) => a + e.rawBytes, 0) || 1;
  const map = new Map<string, FieldStat & { set: Set<string> }>();
  for (const e of events) {
    for (const f of e.fields) {
      let s = map.get(f.name);
      if (!s) {
        s = { name: f.name, presence: 0, totalBytes: 0, avgBytes: 0, shareOfVolume: 0, samples: [], set: new Set() };
        map.set(f.name, s);
      }
      s.presence++;
      s.totalBytes += f.bytes;
      if (s.set.size < 5) s.set.add(f.value.length > 80 ? f.value.slice(0, 77) + '...' : f.value);
    }
  }
  return [...map.values()].map(({ set, ...s }) => ({
    ...s,
    avgBytes: s.totalBytes / s.presence,
    shareOfVolume: s.totalBytes / total,
    samples: [...set],
  }));
}
