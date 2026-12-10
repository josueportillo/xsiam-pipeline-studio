# XSIAM Pipeline Studio

A standalone web app (no AI model) for designing **Cortex XSIAM Data Pipeline** filter rules and estimating ingestion savings, one workspace per customer.

## Features
- **Workspaces** per customer, each with any number of data sources (saved in the browser, export/import as JSON).
- **Multiple pipelines per data source**: split one vendor-product into filtered streams (for example security events to Analytics, noisy events to Data Lake), each with its own drop/keep-only conditions, dropped fields, sampling, tier and target dataset. A complementary pipeline button creates the exact inverse filter. Overlaps (events ingested twice) and gaps (events dropped by every pipeline) are flagged.
- **Parsing rule header** per pipeline: the tier in XSIAM follows the parsing rule (`tier=lake`, `*_lake_raw` dataset for Data Lake).
- **Log sample parsing**: JSON / JSON Lines, CEF, LEEF, key=value, CSV, raw text (auto-detected).
- **Visual field picker** auto-populated from the sample, ranked by share of volume. Keep/filter fields with a click; click a sample value to drop events with that value.
- **XQL generator** using only the stages the Data Pipeline filter supports (`filter`, `fields`, `switch`), with system-field protection and schema-loss warnings.
- **Size before/after** per event and per source, % saving, and the total size of filtered fields (the Data Pipeline licensing volume).
- **Workspace dashboard**: volume per source in GB/day or EPS, daily and monthly savings, breakdown by destination, optional cost per GB, and an XQL query on `metrics_source` to measure real volumes.
- **3D pipeline diagram** (three.js): sources → filter → parsing → destination (Analytics or Data Lake tier), flow width by volume, and the filtered-out volume.
- **Knowledge base** mirrored from the Cortex Documentation Portal MCP and refreshed weekly by a GitHub Action (`.github/workflows/refresh-kb.yml`, `scripts/refresh-kb.mjs`). When pages change, an issue is opened to review `src/kb/xsiam.ts`.

## Field recommendations (keep/drop)

The field selection tags every field so you can cut volume without breaking analytics or stitching:

- 🔒 **Required**: feeds a stitching field (IP, port, protocol, user, host, event type/outcome) or a mandatory XDM field of the network/authentication stories. Missing mandatory fields drop the event from the story.
- ⭐ **Modeled**: mapped to another XDM field by the data model.
- ✂️ **Not modeled**: in the dataset schema but not read by the data model. "Apply recommended" drops these.
- Dashed tags are name-based guesses, used for custom sources with no catalog match.

Sources:
- `src/kb/field-catalog.json` is built by `scripts/build-field-catalog.mjs` from the official Cortex Marketplace modeling rules (github.com/demisto/content, `Packs/*/ModelingRules`). `scripts/catalog-categories.mjs` links packs to the Analytics alerts reference and to story types.
- `kb/alert-reference.json` mirrors the Analytics alerts reference (alerts per data source).
- Native Palo Alto Networks sources (NGFW, GlobalProtect) have built-in models, so their entries are curated in `src/kb/catalog.ts` and should be verified in the tenant.
- Sources modeled from `_raw_log` (for example Cisco ASA) are flagged: field drops save nothing there, so use event filters or sampling.

The weekly GitHub Action refreshes both files.

## How savings are calculated
Each pipeline is assumed to receive the full stream of its source (the docs don't say how events are distributed). Per pipeline, for each sample event, each field's byte contribution is measured. Filtered fields subtract their bytes; dropped events subtract all their bytes; the sampling ratio is applied after the filter (as XSIAM does). The resulting reduction % is applied to the source's daily volume (GB/day, or EPS × average event size × 86,400). The source volume is split into Analytics, Data Lake and dropped. Savings are the dropped volume; a workspace toggle also counts Data Lake routing as savings, since the docs don't say whether it counts toward the Data Pipeline license. GB = 10^9 bytes.

## Develop
```bash
npm install
npm run dev
npm run build
node scripts/refresh-kb.mjs   # refresh the docs mirror
```
