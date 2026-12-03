# Reconcile360
An original, full-stack sandbox prototype for financial movement reconciliation.
- Server: Cloudflare Worker, persistent D1 SQLite, REST APIs.
- Data: synthetic CSV evidence, fixed versioned demo MID rules, integer paise, fail-closed reconciliation.
- Workflow: import, L1 capture/amount match, L2 fee, L3 beneficiaries & allocation, L4 settlement evidence, L5 approved writeback.
- Database: movements, batches, payment_records, audit.
- Demo: 11 sample movements; five validated, four exceptions, two awaiting evidence.
- Agent: deterministic, evidence-backed investigation and recommended actions; no external LLM required.
- No production data, fund transfers or external database integrations.
- `npm run dev` runs a local ephemeral SQLite preview; `npm run build` packages the Worker.

## Operations V2
The legacy dashboard remains at / (and /legacy). Import supports legacy CSV and
normalized V2 CSV/JSON evidence packets. V2 batches automatically run the
reconciliation engine; see /operations for evidence, rules, run history and
approval. Hosted imports accept at most 50 packets per batch and 1 MB per file.
The additive migration preserves legacy data. Run npm test for the complete
local SQLite/D1-compatible import and reconciliation regression suite.

## Mapping-led workspace and post-capture lifecycle
The main workspace at / preserves the transaction, bank settlement and legacy
CSV imports, versioned merchant/lender mappings, and approval control logic.
The Lifecycle register adds independent evidence tracks for capture, LMS
settlement/ledger, lender routing, refunds/recovery, loan closure/reversal
and partner books. Its append-only `lifecycle_events` table retains source
values, normalized paise, timestamps, event identifiers and batch history.

In Import, preview the seven synthetic payments and then the 52 synthetic
lifecycle evidence events, confirming each batch. Open Lifecycle to inspect
the evidence timeline, findings and all 63 checks. Business rules → Post-capture
lifecycle contains the track diagrams, control catalogue and source-data
contract. Download the sample files or individual event templates there.
Design proposals and unresolved source-policy questions remain explicitly
labelled and are not treated as automatic financial instructions.

Current ingestion is CSV only; future authenticated gateway, LSP/LMS and lender
API adapters can normalize into this same evidence model. No connector secrets,
live customer data, payment execution, real bank integration, or external
LMS writeback are included. The existing reconciliation status and lifecycle
evidence outcome intentionally remain separate.

## Live analytics and evidence-grounded Ask
The dashboard replays explicitly synthetic transactions at a stable historical
arrival cadence and measures current month-to-date against the same elapsed
local time last month (STLM) and the best historical month (STBM). Each cohort
uses actual simulated ledger rows and the same reconciliation checks; refreshes
append demo payments without rewriting past periods. Small or zero denominators
are shown as absolute changes instead of misleading percentage growth.

Ask Reconcile360 uses deterministic intent routing, SQL-backed retrieval,
calculations and traceable payment evidence, not an external LLM. Unsupported
questions are not answered by inventing facts. All examples remain synthetic.

## Evaluate and run locally
Use Node.js 22.13+ (or 24). No API key or external database is required.
```sh
npm test
npm run validate
npm run dev
```
Open the URL printed by the development server. Local storage is ephemeral.
Test fixtures include 34 reconciliation cases, 10 invalid/duplicate inputs,
48 Ask scenarios, lifecycle and workflow checks, and historical-volume regression.
The production-style deployment uses a Worker and D1; this is a demonstration,
not a production settlement system or a connected financial institution.

## Portfolio edition
This standalone source export removes organization-specific policy text and
hosted project identifiers. It contains synthetic examples only. The original
private deployment has a separate rule catalogue and is not included. Run the
local preview to demonstrate the engine, benchmark, lifecycle and evidence-backed
Ask workflow. See docs/WALKTHROUGH.md and docs/EVALUATION.md.
