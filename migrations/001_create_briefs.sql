-- 001_create_briefs.sql
-- Stores analyzed BidSift briefs cleanly in Lakebase Postgres (Neon).
-- Demo entries remain client-side only and are never stored in this table.

CREATE TABLE IF NOT EXISTS briefs (
  id TEXT PRIMARY KEY,
  pasted_text TEXT NOT NULL,
  source_url TEXT,
  buyer TEXT,
  analysis_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_briefs_created_at
  ON briefs (created_at DESC, id DESC);
