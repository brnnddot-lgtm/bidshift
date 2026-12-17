-- 006_phase3_sync_locking.sql
-- Phase 3 Production Hardening: Atomic per-source lease locking, fencing tokens,
-- lock ownership tracking, and stale running sync recovery indexes.

ALTER TABLE radar_sources
  ADD COLUMN IF NOT EXISTS sync_lock_owner TEXT,
  ADD COLUMN IF NOT EXISTS sync_lock_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sync_fence_token BIGINT NOT NULL DEFAULT 0;

ALTER TABLE radar_sync_runs
  ADD COLUMN IF NOT EXISTS lock_owner TEXT,
  ADD COLUMN IF NOT EXISTS fence_token BIGINT;

CREATE INDEX IF NOT EXISTS idx_radar_sync_runs_status_started
  ON radar_sync_runs (status, started_at DESC);
