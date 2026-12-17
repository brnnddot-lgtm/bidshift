-- 002_add_user_id_to_briefs.sql
-- Adds nullable owner user_id for private beta per-user isolation.
-- Existing rows retain user_id = NULL so prior BRNND briefs remain untouched
-- and hidden from signed-in accounts.

ALTER TABLE briefs
  ADD COLUMN IF NOT EXISTS user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_briefs_user_created_at
  ON briefs (user_id, created_at DESC, id DESC)
  WHERE user_id IS NOT NULL;
