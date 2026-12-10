// Curated knowledge from the Cortex XSIAM documentation (via the Cortex Documentation Portal MCP).
// Source pages are mirrored in /kb/pages and checked weekly by scripts/refresh-kb.mjs.
// When the refresh job reports a change, review it and update these constants.

export const KB_VERIFIED_AT = '2026-12-10';

export const DOC_LINKS = {
  configurePipelines: 'https://cortex-docs.paloaltonetworks.com/cortex-xsiam/configure-cortex-xsiam/data-management/configure-data-pipelines',
  dataLakeTier: 'https://cortex-docs.paloaltonetworks.com/cortex-xsiam/configure-cortex-xsiam/data-management/configure-cortex-data-lake-tier',
  optimize: 'https://cortex-docs.paloaltonetworks.com/cortex-xsiam/configure-cortex-xsiam/data-management/optimize-data-management-in-cortex-xsiam',
  switchStage: 'https://cortex-docs.paloaltonetworks.com/xql-command-reference-guide/readme/stages/switch',
  fieldsStage: 'https://cortex-docs.paloaltonetworks.com/xql-command-reference-guide/readme/stages/fields',
  filterStage: 'https://cortex-docs.paloaltonetworks.com/xql-command-reference-guide/readme/stages/filter',
  operators: 'https://cortex-docs.paloaltonetworks.com/cortex-xsiam/reference-and-developer-docs/cortex-agentix-xql/get-started-with-xql/supported-operators',
  ingestionMetrics: 'https://cortex-docs.paloaltonetworks.com/cortex-xsiam/configure-cortex-xsiam/cortex-xsiam-data-sources/administration-and-troubleshooting/overview-of-data-ingestion-metrics',
};

// "Destination: The target storage where data resides after processing.
//  This includes Cortex XSIAM (Analytics or Data Lake tiers)."
export const DESTINATIONS = [
  {
    id: 'analytics',
    label: 'Cortex XSIAM – Analytics tier',
    short: 'Analytics',
    provider: 'Cortex XSIAM',
    description: 'Real-time detection and response. Full AI/ML analytics and correlation rules. Mandatory minimum 100 GB/day.',
    color: '#00c08b',
  },
  {
    id: 'datalake',
    label: 'Cortex XSIAM – Data Lake tier',
    short: 'Data Lake',
    provider: 'Cortex XSIAM',
    description: 'Cost-effective investigation and compliance. No AI/ML; correlation rules consume Compute Units. Optional add-on, minimum 50 GB/day. PANW firewall logs cannot be stored here.',
    color: '#3b82f6',
  },
] as const;

export type Destination = (typeof DESTINATIONS)[number]['id'];

export const SUPPORTED_STAGES = ['filter', 'fields', 'switch'] as const;

export const SUPPORTED_FUNCTIONS = [
  'add', 'subtract', 'multiply', 'divide', 'ceil', 'floor', 'pow', 'round', 'concat', 'format_string', 'len',
  'lowercase', 'uppercase', 'ltrim', 'rtrim', 'trim', 'split', 'string_count', 'replace', 'wildcard_match',
  'regextract', 'replex', 'if', 'coalesce', 'to_boolean', 'to_float', 'to_integer', 'to_number', 'to_string',
  'to_timestamp', 'to_epoch', 'to_json_string', 'current_time', 'extract_time', 'format_timestamp',
  'parse_timestamp', 'parse_epoch', 'timestamp_diff', 'timestamp_seconds', 'incidr', 'incidr6', 'incidrlist',
  'ip_to_int', 'safe_ip_to_int', 'int_to_ip', 'is_ipv4', 'is_ipv4_public', 'is_known_private_ipv4', 'is_ipv6',
  'is_ipv6_public', 'is_known_private_ipv6', 'json_extract', 'json_extract_array', 'json_extract_scalar',
  'json_extract_scalar_array', 'object_create', 'object_merge', 'md5', 'sha1', 'sha256', 'sha512',
  'convert_to_base_64', 'convert_from_base_64',
];

// System fields that cannot be excluded (switch stage reference). Names are case-insensitive.
export const SYSTEM_FIELDS = ['_time', '_insert_time', '_raw_log', '_id', '_vendor', '_product', '_tag', '_reception_time'];
export const isSystemField = (f: string) => {
  const l = f.toLowerCase();
  return SYSTEM_FIELDS.includes(l) || l.startsWith('_collector_');
};

export const WARNINGS = {
  schemaLoss: 'If you drop specific fields (columns) in your filter rule, the data schema is lost. As a result, Cortex XSIAM cannot apply built-in analytics to the ingested data.',
  detectors: 'Configuring a filter may remove data required by built-in detectors. XSIAM shows a non-blocking warning if a filter impacts fields required by out-of-the-box detectors.',
  sampling: 'If you configure both Rule Details and a Data sampling ratio, Cortex XSIAM processes the filtering logic first, then applies the sampling ratio (1-99%).',
  simulate: 'Always validate the generated rule with Simulate in the Data Pipeline wizard before saving. The docs do not state whether every payload field is exposed as a column at the filter stage.',
  licensing: 'The Data Pipeline add-on is licensed on GB savings from filtering and routing before ingestion; the Ingestion Dashboard reports savings as data dropped/filtered. The docs do not say whether routing to the Data Lake tier alone counts as savings. Overages are handled commercially, not enforced.',
  split: 'A single Vendor-Product can feed multiple pipelines, splitting a data source into distinct filtered streams for different datasets. The destination tier is read-only in the wizard and follows the parsing rule (Data Lake: tier=lake and a _lake_raw dataset).',
};

export const PIPELINE_ORDER = ['Source', 'Filter', 'Parse', 'Model', 'Destination'];

// XQL to measure per-source daily volume in a customer tenant (metrics_source dataset, 5-minute buckets).
export const VOLUME_QUERY = `config timeframe = 7d
| dataset = metrics_source
| filter _vendor != null
| comp sum(total_size_bytes) as bytes, sum(total_event_count) as events by _vendor, _product
| alter gb_per_day = divide(divide(bytes, 1000000000), 7),
        eps = divide(divide(events, 7), 86400)
| sort desc gb_per_day`;
