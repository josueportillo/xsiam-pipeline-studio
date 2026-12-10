import type { LogFormat } from './parse';
import type { Destination } from '../kb/xsiam';

export type ConditionOp = 'eq' | 'neq' | 'contains' | 'not_contains' | 'in' | 'regex' | 'incidr' | 'is_empty';

export interface DropCondition {
  id: string;
  field: string;
  op: ConditionOp;
  value: string;
}

export type VolumeUnit = 'gbday' | 'eps';

/**
 * One Data Pipeline fed by the data source. A vendor-product can feed several pipelines
 * ("split a data source or connector into distinct filtered streams for different datasets").
 * Each pipeline is assumed to see the full stream; its filter decides what it keeps.
 */
export interface Pipeline {
  id: string;
  name: string;
  conditionMode: 'drop' | 'keep'; // drop events matching any condition, or keep only events matching any condition
  conditions: DropCondition[];
  droppedFields: string[];
  fieldsMode: 'exclude' | 'include';
  samplingRatio: number; // 1-100, 100 = no sampling
  destination: Destination | '';
  dataset: string; // target dataset of the parsing rule; empty = auto
}

export interface DataSource {
  id: string;
  name: string;
  vendor: string;
  product: string;
  format: LogFormat;
  sample: string;
  volume: { unit: VolumeUnit; value: number };
  notes: string;
  pipelines: Pipeline[];
  catalogId?: string; // known source from the field catalog (src/kb/catalog.ts); unset = custom source
}

export interface Workspace {
  id: string;
  name: string;
  customer: string;
  costPerGB: number; // optional, 0 = hidden
  currency: string;
  countLakeAsSavings: boolean; // docs don't say whether Data Lake routing counts as Data Pipeline GB savings
  sources: DataSource[];
  diagramInitialized: boolean;
  createdAt: string;
  updatedAt: string;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newPipeline(partial: Partial<Pipeline> = {}): Pipeline {
  return {
    id: uid(),
    name: 'Pipeline 1',
    conditionMode: 'drop',
    conditions: [],
    droppedFields: [],
    fieldsMode: 'exclude',
    samplingRatio: 100,
    destination: '',
    dataset: '',
    ...partial,
  };
}

export function newSource(partial: Partial<DataSource> = {}): DataSource {
  return {
    id: uid(),
    name: 'New data source',
    vendor: '',
    product: '',
    format: 'auto',
    sample: '',
    volume: { unit: 'gbday', value: 0 },
    notes: '',
    pipelines: [newPipeline()],
    ...partial,
  };
}

export function newWorkspace(name: string, customer = ''): Workspace {
  const now = new Date().toISOString();
  return { id: uid(), name, customer, costPerGB: 0, currency: 'USD', countLakeAsSavings: false, sources: [], diagramInitialized: false, createdAt: now, updatedAt: now };
}

/** Upgrades workspaces saved by v1 (one filter + destination per source) to the pipeline model. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function migrateWorkspace(w: any): Workspace {
  const sources = (w.sources ?? []).map((s: any) => {
    if (Array.isArray(s.pipelines)) return s as DataSource;
    const { droppedFields, fieldsMode, conditions, samplingRatio, destination, ...rest } = s;
    return {
      ...rest,
      pipelines: [newPipeline({ name: 'Pipeline 1', droppedFields: droppedFields ?? [], fieldsMode: fieldsMode ?? 'exclude', conditions: conditions ?? [], samplingRatio: samplingRatio ?? 100, destination: destination ?? '' })],
    } as DataSource;
  });
  return { countLakeAsSavings: false, ...w, sources } as Workspace;
}
