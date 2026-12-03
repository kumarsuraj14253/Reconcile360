CREATE TABLE v2_transactions (id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 1, packet TEXT NOT NULL, added_at TEXT NOT NULL, updated_at TEXT NOT NULL, result TEXT, run_id TEXT, result_revision INTEGER);
--> statement-breakpoint
CREATE TABLE v2_runs (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, rule_version TEXT NOT NULL, settings TEXT NOT NULL, count INTEGER NOT NULL, summary TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE v2_run_items (run_id TEXT NOT NULL, payment_id TEXT NOT NULL, revision INTEGER NOT NULL, packet TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(run_id,payment_id));
--> statement-breakpoint
CREATE TABLE v2_events (id TEXT PRIMARY KEY, at TEXT NOT NULL, type TEXT NOT NULL, payment_id TEXT, detail TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE v2_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE v2_approvals (payment_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, run_id TEXT NOT NULL, approved_at TEXT NOT NULL, amount_paise INTEGER NOT NULL, rule_version TEXT NOT NULL);
