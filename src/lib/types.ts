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

export interface DataSource {
  id: string;
  name: string;
  vendor: string;
  product: string;
  format: LogFormat;
  sample: string;
  droppedFields: string[];
  fieldsMode: 'exclude' | 'include';
  conditions: DropCondition[];
  samplingRatio: number; // 1-100, 100 = no sampling
  volume: { unit: VolumeUnit; value: number };
  destination: Destination | '';
  notes: string;
}

export interface Workspace {
  id: string;
  name: string;
  customer: string;
  costPerGB: number; // optional, 0 = hidden
  currency: string;
  sources: DataSource[];
  diagramInitialized: boolean;
  createdAt: string;
  updatedAt: string;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newSource(partial: Partial<DataSource> = {}): DataSource {
  return {
    id: uid(),
    name: 'New data source',
    vendor: '',
    product: '',
    format: 'auto',
    sample: '',
    droppedFields: [],
    fieldsMode: 'exclude',
    conditions: [],
    samplingRatio: 100,
    volume: { unit: 'gbday', value: 0 },
    destination: '',
    notes: '',
    ...partial,
  };
}

export function newWorkspace(name: string, customer = ''): Workspace {
  const now = new Date().toISOString();
  return { id: uid(), name, customer, costPerGB: 0, currency: 'USD', sources: [], diagramInitialized: false, createdAt: now, updatedAt: now };
}
