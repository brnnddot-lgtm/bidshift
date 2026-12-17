-- 009_phase4b_quality_and_test_budget.sql
-- Phase 4B: Global live test spending limit ($2.00 cap),
-- cross-revision opportunity deduplication with amendment history,
-- and procurement scope classification.

ALTER TABLE ai_usage_logs
  ADD COLUMN IF NOT EXISTS is_live_test BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_live_test
  ON ai_usage_logs (is_live_test, status, cache_hit, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_live_test_budget (
  id TEXT PRIMARY KEY,
  max_total_usd NUMERIC NOT NULL DEFAULT 2.00 CHECK (max_total_usd >= 0 AND max_total_usd <= 2.00),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO ai_live_test_budget (id, max_total_usd)
VALUES ('phase4b_global', 2.00)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE discovered_opportunities
  ADD COLUMN IF NOT EXISTS canonical_group_key TEXT,
  ADD COLUMN IF NOT EXISTS superseded_by_opportunity_id TEXT REFERENCES discovered_opportunities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revision_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS procurement_scope_type TEXT NOT NULL DEFAULT 'standard_procurement';

CREATE INDEX IF NOT EXISTS idx_discovered_opp_canonical_group
  ON discovered_opportunities (canonical_group_key, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_discovered_opp_superseded
  ON discovered_opportunities (superseded_by_opportunity_id, is_expired);
