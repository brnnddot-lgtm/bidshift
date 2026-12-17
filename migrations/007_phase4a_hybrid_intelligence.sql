-- 007_phase4a_hybrid_intelligence.sql
-- Phase 4A: Hybrid Intelligence Foundation
-- Adds normalized service taxonomy & procurement method separation,
-- cached/hashed procurement documents with OCR & security flags,
-- durable analysis workflow jobs, versioned structured requirements,
-- and configurable AI spending limit policies.

ALTER TABLE discovered_opportunities
  ADD COLUMN IF NOT EXISTS normalized_service_category TEXT,
  ADD COLUMN IF NOT EXISTS procurement_method TEXT,
  ADD COLUMN IF NOT EXISTS taxonomy_confidence TEXT,
  ADD COLUMN IF NOT EXISTS taxonomy_signals_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_discovered_opp_norm_category
  ON discovered_opportunities (normalized_service_category, is_expired);

CREATE TABLE IF NOT EXISTS procurement_documents (
  id TEXT PRIMARY KEY,
  discovered_opportunity_id TEXT REFERENCES discovered_opportunities(id) ON DELETE CASCADE,
  owner_user_id TEXT,
  source_url TEXT NOT NULL,
  source_domain TEXT NOT NULL,
  title TEXT NOT NULL,
  document_role TEXT NOT NULL DEFAULT 'primary_notice',
  mime_type TEXT,
  byte_size INTEGER,
  document_hash TEXT NOT NULL,
  text_hash TEXT,
  total_pages INTEGER NOT NULL DEFAULT 0,
  is_scanned BOOLEAN NOT NULL DEFAULT FALSE,
  ocr_provider TEXT,
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  extraction_error TEXT,
  extracted_text TEXT,
  pages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  security_flags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_procurement_docs_opp
  ON procurement_documents (discovered_opportunity_id, retrieved_at DESC);

CREATE INDEX IF NOT EXISTS idx_procurement_docs_hash
  ON procurement_documents (document_hash);

CREATE INDEX IF NOT EXISTS idx_procurement_docs_url_hash
  ON procurement_documents (source_url, document_hash);

CREATE TABLE IF NOT EXISTS analysis_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  discovered_opportunity_id TEXT NOT NULL REFERENCES discovered_opportunities(id) ON DELETE CASCADE,
  brief_id TEXT REFERENCES briefs(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  inngest_event_id TEXT,
  profile_version INTEGER NOT NULL DEFAULT 0,
  document_bundle_hash TEXT,
  stage TEXT NOT NULL DEFAULT 'queued',
  stage_label TEXT NOT NULL DEFAULT 'Queued',
  progress_percent INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  cancel_requested BOOLEAN NOT NULL DEFAULT FALSE,
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  total_documents INTEGER NOT NULL DEFAULT 0,
  processed_documents INTEGER NOT NULL DEFAULT 0,
  document_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  extracted_requirements_json JSONB,
  analysis_summary_json JSONB,
  estimated_cost_usd NUMERIC NOT NULL DEFAULT 0,
  provider_model TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_user_created
  ON analysis_jobs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_idempotency
  ON analysis_jobs (user_id, idempotency_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_opp_user
  ON analysis_jobs (discovered_opportunity_id, user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS structured_requirements (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES analysis_jobs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  discovered_opportunity_id TEXT NOT NULL REFERENCES discovered_opportunities(id) ON DELETE CASCADE,
  schema_version INTEGER NOT NULL DEFAULT 1,
  requirement_index INTEGER NOT NULL,
  category TEXT NOT NULL,
  mandatory_classification TEXT NOT NULL,
  original_text TEXT NOT NULL,
  structured_condition_json JSONB,
  document_id TEXT REFERENCES procurement_documents(id) ON DELETE SET NULL,
  page_number INTEGER,
  supporting_quotation TEXT,
  evidence_verification_status TEXT NOT NULL,
  company_matching_status TEXT NOT NULL,
  missing_information TEXT,
  recommended_action TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_structured_reqs_job
  ON structured_requirements (job_id, requirement_index ASC);

CREATE INDEX IF NOT EXISTS idx_structured_reqs_user_opp
  ON structured_requirements (user_id, discovered_opportunity_id);

ALTER TABLE ai_usage_logs
  ADD COLUMN IF NOT EXISTS job_id TEXT,
  ADD COLUMN IF NOT EXISTS prompt_tokens INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completion_tokens INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS ai_budget_policies (
  user_id TEXT PRIMARY KEY,
  daily_limit_usd NUMERIC NOT NULL DEFAULT 1.00,
  monthly_limit_usd NUMERIC NOT NULL DEFAULT 10.00,
  hard_stop BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
