# Evaluation
Run npm test and npm run validate. Test cases assert exact paise amounts and classifications.
- 34 reconciliation scenarios and 10 invalid/duplicate inputs: 44 expected results.
- 48 grounded Ask scenarios (scope, unsupported intent, rates, exact references and evidence).
- 63 lifecycle evidence checks, 7 linked cases, 13 control-logic simulations.
- Benchmarks: 96 scheduled synthetic payments/day; three complete historical months and current period; idempotent additive backfill. An 18-refresh stress test verifies stable historical snapshots, detail reconciliation and honest low-base labels.
No external LLM is called. Automated tests measure deterministic behavior, not production accuracy or independent model quality.
