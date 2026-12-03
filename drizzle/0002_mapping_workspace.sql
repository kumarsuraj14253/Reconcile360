CREATE TABLE IF NOT EXISTS mapping_versions (
 kind TEXT NOT NULL, record_key TEXT NOT NULL, version INTEGER NOT NULL,
 effective_from TEXT NOT NULL, effective_to TEXT, active INTEGER NOT NULL,
 data_json TEXT NOT NULL, actor TEXT NOT NULL, changed_at TEXT NOT NULL,
 PRIMARY KEY(kind,record_key,version)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS mapped_transactions (
 payment_key TEXT PRIMARY KEY, batch_id TEXT NOT NULL, payload TEXT NOT NULL,
 result_json TEXT NOT NULL, mapping_snapshot TEXT, created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS bank_settlements (
 settlement_key TEXT PRIMARY KEY, batch_id TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS import_batches (
 id TEXT PRIMARY KEY, filename TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL, summary_json TEXT NOT NULL, rows_json TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS workspace_commits (
 revision INTEGER PRIMARY KEY, committed_at TEXT NOT NULL
);
