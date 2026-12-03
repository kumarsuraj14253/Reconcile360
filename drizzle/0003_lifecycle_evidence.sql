CREATE TABLE IF NOT EXISTS lifecycle_events (
 event_key TEXT PRIMARY KEY,
 batch_id TEXT NOT NULL,
 payment_key TEXT,
 loan_key TEXT,
 event_type TEXT NOT NULL,
 event_time TEXT NOT NULL,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lifecycle_events_payment ON lifecycle_events(payment_key,event_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lifecycle_events_loan ON lifecycle_events(loan_key,event_time);
