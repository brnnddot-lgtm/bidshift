-- 010_phase4c_multipass_intelligence.sql
-- Phase 4C: Section-aware multi-pass extraction, coverage tracking,
-- deterministic deadline intelligence, versioned cache isolation, and pass-level usage accounting.

ALTER TABLE analysis_jobs
  ADD COLUMN IF NOT EXISTS evaluation_version INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS extraction_mode TEXT NOT NULL DEFAULT 'single_pass',
  ADD COLUMN IF NOT EXISTS coverage_report_json JSONB,
  ADD COLUMN IF NOT EXISTS deadline_report_json JSONB;

ALTER TABLE ai_usage_logs
  ADD COLUMN IF NOT EXISTS pass_index INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS section_scope TEXT;

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_cache_version
  ON analysis_jobs (user_id, discovered_opportunity_id, profile_version, document_bundle_hash, evaluation_version, stage);
