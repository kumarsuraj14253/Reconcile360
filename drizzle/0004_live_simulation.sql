CREATE TABLE IF NOT EXISTS demo_live_payments (
 payment_key TEXT PRIMARY KEY,
 gateway TEXT NOT NULL,
 received_at INTEGER NOT NULL,
 evidence_at INTEGER NOT NULL,
 local_day TEXT NOT NULL,
 amount INTEGER NOT NULL,
 initial_status TEXT NOT NULL,
 final_status TEXT NOT NULL,
 detail_json TEXT NOT NULL,
 origin TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS demo_live_received_idx ON demo_live_payments(received_at,gateway);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS demo_live_seed_days (local_day TEXT PRIMARY KEY);
