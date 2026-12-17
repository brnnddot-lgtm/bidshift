-- 011_phase4d_decision_intelligence.sql
-- Phase 4D: Independent 6-dimension assessments, standards registry support,
-- multilingual canonical normalization, and evaluation_version = 4 cache isolation.
-- Fully additive & backwards-compatible with deployed Phase 4A workers.

ALTER TABLE analysis_jobs
  ADD COLUMN IF NOT EXISTS dimension_assessments_json JSONB;
