-- 008_phase4a_security_hardening.sql
-- Phase 4A Security and Cost Protection Hardening
-- Adds retry-safe provider candidate checkpointing on analysis_jobs,
-- atomic budget reservation indexing on ai_usage_logs,
-- and strict tenant ownership indexing on procurement_documents.

ALTER TABLE analysis_jobs
  ADD COLUMN IF NOT EXISTS raw_candidates_json JSONB;

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_status_created
  ON ai_usage_logs (user_id, status, cache_hit, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_procurement_docs_owner_opp
  ON procurement_documents (owner_user_id, discovered_opportunity_id, retrieved_at DESC);
