-- 005_phase3_opportunity_radar.sql
-- Phase 3: Opportunity Radar discovery sources, normalized discovered opportunities,
-- per-user saved/shortlisted actions, sync run logs, and AI cost/cache ledger.
-- Preserves all Phase 1 & Phase 2 tables and rows intact.

CREATE TABLE IF NOT EXISTS radar_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  adapter_kind TEXT NOT NULL,
  base_url TEXT NOT NULL,
  auth_mode TEXT NOT NULL DEFAULT 'none',
  license_note TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sync_interval_minutes INTEGER NOT NULL DEFAULT 360,
  rate_limit_ms INTEGER NOT NULL DEFAULT 350,
  max_pages_per_run INTEGER NOT NULL DEFAULT 3,
  cursor_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_status TEXT NOT NULL DEFAULT 'never_synced',
  last_error TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  total_synced_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS radar_sync_runs (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES radar_sources(id) ON DELETE CASCADE,
  triggered_by_user_id TEXT,
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'running',
  fetched_count INTEGER NOT NULL DEFAULT 0,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  expired_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_radar_sync_runs_source_started
  ON radar_sync_runs (source_id, started_at DESC);

CREATE TABLE IF NOT EXISTS discovered_opportunities (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES radar_sources(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  external_reference TEXT,
  title TEXT NOT NULL,
  buyer_organization TEXT,
  description TEXT NOT NULL,
  service_category TEXT,
  cpv_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  country TEXT,
  delivery_location TEXT,
  language TEXT,
  published_at TIMESTAMPTZ,
  submission_deadline_at TIMESTAMPTZ,
  deadline_timezone TEXT,
  deadline_display TEXT,
  is_expired BOOLEAN NOT NULL DEFAULT FALSE,
  contract_value_min NUMERIC,
  contract_value_max NUMERIC,
  contract_currency TEXT,
  eligibility_restrictions JSONB NOT NULL DEFAULT '[]'::jsonb,
  international_eligible BOOLEAN,
  notice_url TEXT NOT NULL,
  documents_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  contact_email TEXT,
  submission_route TEXT,
  source_metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  content_hash TEXT NOT NULL,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_discovered_opp_source
  ON discovered_opportunities (source_id, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_discovered_opp_deadline
  ON discovered_opportunities (is_expired, submission_deadline_at ASC);

CREATE INDEX IF NOT EXISTS idx_discovered_opp_published
  ON discovered_opportunities (published_at DESC);

CREATE TABLE IF NOT EXISTS saved_opportunities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  opportunity_id TEXT NOT NULL REFERENCES discovered_opportunities(id) ON DELETE CASCADE,
  linked_brief_id TEXT REFERENCES briefs(id) ON DELETE SET NULL,
  bid_workspace_status TEXT,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, opportunity_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_opportunities_user
  ON saved_opportunities (user_id, saved_at DESC);

ALTER TABLE briefs
  ADD COLUMN IF NOT EXISTS discovered_opportunity_id TEXT REFERENCES discovered_opportunities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS content_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_briefs_user_discovered_opp
  ON briefs (user_id, discovered_opportunity_id);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  opportunity_id TEXT REFERENCES discovered_opportunities(id) ON DELETE SET NULL,
  brief_id TEXT REFERENCES briefs(id) ON DELETE SET NULL,
  content_hash TEXT NOT NULL,
  profile_version INTEGER,
  provider_model TEXT NOT NULL,
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  estimated_cost_usd NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_created
  ON ai_usage_logs (user_id, created_at DESC);

INSERT INTO radar_sources (
  id, name, adapter_kind, base_url, auth_mode, license_note,
  enabled, sync_interval_minutes, rate_limit_ms, max_pages_per_run
)
VALUES
  (
    'world_bank',
    'World Bank Procurement Notices',
    'world_bank_v2',
    'https://search.worldbank.org/api/v2/procnotices',
    'none',
    'World Bank Open Data — public procurement notices REST API v2 (international competitive tenders & REOIs)',
    TRUE,
    360,
    350,
    3
  ),
  (
    'uk_contracts_finder',
    'UK Contracts Finder (OCDS)',
    'uk_contracts_finder_ocds',
    'https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search',
    'none',
    'Crown Commercial Service Open Government Licence v3.0 (OGL) — OCDS public tender feed',
    TRUE,
    360,
    400,
    3
  )
ON CONFLICT (id) DO NOTHING;
