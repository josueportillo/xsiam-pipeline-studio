import type { DataSource, DropCondition, Pipeline } from './types';
import { isSystemField } from '../kb/xsiam';

const SIMPLE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const fieldRef = (f: string) => (SIMPLE_ID.test(f) ? f : '`' + f.replace(/`/g, '') + '`');
const str = (v: string) => '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const isNum = (v: string) => /^-?\d+(\.\d+)?$/.test(v.trim());
export const splitList = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);

export function conditionToXql(c: DropCondition, numericFields: Set<string>): string {
  const f = fieldRef(c.field);
  const lit = (v: string) => (numericFields.has(c.field) && isNum(v) ? v.trim() : str(v));
  switch (c.op) {
    case 'eq': return `${f} = ${lit(c.value)}`;
    case 'neq': return `${f} != ${lit(c.value)}`;
    case 'contains': return `${f} contains ${str(c.value)}`;
    case 'not_contains': return `${f} not contains ${str(c.value)}`;
    case 'in': return `${f} in (${splitList(c.value).map(lit).join(', ')})`;
    case 'regex': return `${f} ~= ${str(c.value)}`;
    case 'incidr': return `${f} incidr ${str(splitList(c.value).join(', '))}`;
    case 'is_empty': return `(${f} = null or ${f} = "")`;
  }
}

export const activeConditions = (p: Pipeline) => p.conditions.filter((c) => c.field && (c.op === 'is_empty' || c.value.trim()));

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Default dataset name, following XSIAM's <vendor>_<product>_raw convention (and _lake_raw for Data Lake). */
export function datasetFor(src: DataSource, p: Pipeline): string {
  if (p.dataset.trim()) return p.dataset.trim();
  const base = `${slugify(src.vendor) || 'vendor'}_${slugify(src.product) || 'product'}`;
  const sameTier = src.pipelines.filter((x) => x.destination === p.destination);
  const suffix = sameTier.length > 1 ? '_' + (slugify(p.name) || String(sameTier.indexOf(p) + 1)) : '';
  return p.destination === 'datalake' ? `${base}${suffix}_lake_raw` : `${base}${suffix}_raw`;
}

/** [INGEST] header of the parsing rule that decides the tier (the pipeline destination is read-only in XSIAM). */
export function parsingRuleHeader(src: DataSource, p: Pipeline): string {
  const parts = [`vendor=${str(src.vendor || 'vendor')}`, `product=${str(src.product || 'product')}`, `target_dataset=${str(datasetFor(src, p))}`, 'no_hit=drop'];
  if (p.destination === 'datalake') parts.push('tier=lake');
  return `[INGEST:${parts.join(', ')}]`;
}

export interface XqlResult {
  xql: string;
  warnings: string[];
}

export function generateXql(src: DataSource, p: Pipeline, allFields: string[], numericFields: Set<string>): XqlResult {
  const warnings: string[] = [];
  const stages: string[] = [];
  const conds = activeConditions(p);

  if (conds.length) {
    if (p.conditionMode === 'keep') {
      const parts = conds.map((c) => (conds.length > 1 ? `(${conditionToXql(c, numericFields)})` : conditionToXql(c, numericFields)));
      stages.push(parts.length === 1 ? `filter ${parts[0]}` : `filter ${parts.join('\n    or ')}`);
    } else {
      // Drop an event when ANY condition matches. The "!= null" guard keeps events that lack the field.
      const parts = conds.map((c) => (c.op === 'is_empty' ? conditionToXql(c, numericFields) : `(${fieldRef(c.field)} != null and ${conditionToXql(c, numericFields)})`));
      stages.push(parts.length === 1 ? `filter not ${parts[0].startsWith('(') ? parts[0] : `(${parts[0]})`}` : `filter not (\n    ${parts.join('\n    or ')}\n  )`);
    }
  }

  const dropped = p.droppedFields.filter((f) => allFields.includes(f));
  const blocked = dropped.filter(isSystemField);
  if (blocked.length) warnings.push(`System fields cannot be excluded and were left out of the rule: ${blocked.join(', ')}`);
  const droppable = dropped.filter((f) => !isSystemField(f));
  const kept = allFields.filter((f) => !droppable.includes(f));

  if (droppable.length) {
    if (p.fieldsMode === 'include') {
      if (kept.length === 0) warnings.push('Every field is dropped. A fields stage must name at least one field.');
      else stages.push(`fields ${kept.map(fieldRef).join(', ')}`);
    } else {
      stages.push(`fields - ${droppable.map(fieldRef).join(', ')}`);
    }
    warnings.push('Dropping fields removes schema information. XSIAM cannot apply built-in analytics to the affected data; check for detector warnings when you save.');
  }

  if (allFields.length === 1 && allFields[0] === '_raw_log') {
    warnings.push('The sample was not recognized as a structured format, so only event conditions on _raw_log can be generated.');
  }
  if (!p.destination) warnings.push('No destination tier selected for this pipeline.');

  const header = [
    `// XSIAM Data Pipeline filter rule – ${p.name}`,
    `// Source: ${src.vendor || '<vendor>'} / ${src.product || '<product>'}  (${src.name})`,
    `// Generated ${new Date().toISOString().slice(0, 10)} by XSIAM Pipeline Studio. Validate with Simulate before saving.`,
  ];
  if (p.samplingRatio < 100) header.push(`// Data sampling ratio: set ${p.samplingRatio}% in the wizard (applied after this filter).`);

  const body = stages.length ? stages.join('\n| ') : '// No filtering: this pipeline receives the full stream.';
  return { xql: header.join('\n') + '\n' + body, warnings };
}
