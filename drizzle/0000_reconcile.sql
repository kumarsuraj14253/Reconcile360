CREATE TABLE batches (
 id TEXT PRIMARY KEY, filename TEXT NOT NULL, created_at TEXT NOT NULL,
 row_count INTEGER NOT NULL, inserted_count INTEGER NOT NULL, skipped_count INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE movements (
 id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, loan_id TEXT NOT NULL, order_id TEXT NOT NULL,
 pg TEXT NOT NULL, mid TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL,
 expected_fee INTEGER, expected_a INTEGER, expected_b INTEGER,
 exposure INTEGER NOT NULL, raw_json TEXT NOT NULL, original_json TEXT NOT NULL,
 checks_json TEXT NOT NULL, reason TEXT NOT NULL, rule_id TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE payment_records (
 payment_id TEXT PRIMARY KEY, loan_id TEXT NOT NULL, amount INTEGER NOT NULL,
 fee INTEGER NOT NULL, seller_credit INTEGER NOT NULL, partner_credit INTEGER NOT NULL,
 state TEXT NOT NULL, synced_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE audit (
 id TEXT PRIMARY KEY, movement_id TEXT NOT NULL, action TEXT NOT NULL,
 detail TEXT NOT NULL, created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_movements_loan ON movements(loan_id);
--> statement-breakpoint
CREATE INDEX idx_audit_movement ON audit(movement_id);
