import type { DataSource, DropCondition } from './types';
import { isSystemField } from '../kb/xsiam';

const SIMPLE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const fieldRef = (f: string) => (SIMPLE_ID.test(f) ? f : '`' + f.replace(/`/g, '') + '`');
const str = (v: string) => '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const isNum = (v: string) => /^-?\d+(\.\d+)?$/.test(v.trim());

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

export const splitList = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);

export interface XqlResult {
  xql: string;
  warnings: string[];
}

export function generateXql(src: DataSource, allFields: string[], numericFields: Set<string>): XqlResult {
  const warnings: string[] = [];
  const stages: string[] = [];
  const conds = src.conditions.filter((c) => c.field && (c.op === 'is_empty' || c.value.trim()));

  if (conds.length) {
    // Drop an event when ANY condition matches. The "!= null" guard keeps events that lack the field.
    const parts = conds.map((c) => (c.op === 'is_empty' ? conditionToXql(c, numericFields) : `(${fieldRef(c.field)} != null and ${conditionToXql(c, numericFields)})`));
    stages.push(parts.length === 1 ? `filter not ${parts[0].startsWith('(') ? parts[0] : `(${parts[0]})`}` : `filter not (\n    ${parts.join('\n    or ')}\n  )`);
  }

  const dropped = src.droppedFields.filter((f) => allFields.includes(f));
  const blocked = dropped.filter(isSystemField);
  if (blocked.length) warnings.push(`System fields cannot be excluded and were left out of the rule: ${blocked.join(', ')}`);
  const droppable = dropped.filter((f) => !isSystemField(f));
  const kept = allFields.filter((f) => !droppable.includes(f));

  if (droppable.length) {
    if (src.fieldsMode === 'include') {
      if (kept.length === 0) warnings.push('Every field is dropped. A fields stage must name at least one field.');
      else stages.push(`fields ${kept.map(fieldRef).join(', ')}`);
    } else {
      stages.push(`fields - ${droppable.map(fieldRef).join(', ')}`);
    }
    warnings.push('Dropping fields removes schema information. XSIAM cannot apply built-in analytics to the affected data; check for detector warnings when you save.');
  }

  if (allFields.length === 1 && allFields[0] === '_raw_log') {
    warnings.push('The sample was not recognized as a structured format, so only event drop conditions on _raw_log can be generated.');
  }

  const header = [
    `// XSIAM Data Pipeline filter rule`,
    `// Source: ${src.vendor || '<vendor>'} / ${src.product || '<product>'}  (${src.name})`,
    `// Generated ${new Date().toISOString().slice(0, 10)} by XSIAM Pipeline Studio. Validate with Simulate before saving.`,
  ];
  if (src.samplingRatio < 100) header.push(`// Data sampling ratio: set ${src.samplingRatio}% in the wizard (applied after this filter).`);

  const body = stages.length ? stages.join('\n| ') : '// No filtering selected: choose fields to drop or add event drop conditions.';
  return { xql: header.join('\n') + '\n' + body, warnings };
}
