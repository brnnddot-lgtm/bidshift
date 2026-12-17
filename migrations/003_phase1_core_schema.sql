-- 003_phase1_core_schema.sql
-- Phase 1 relational foundation for companies, capabilities, experience, documents,
-- team members, opportunities, requirements, analyses, and bids.
-- Preserves the existing briefs table and all existing rows untouched.

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT UNIQUE,
  hq_country TEXT,
  hq_region TEXT,
  languages JSONB NOT NULL DEFAULT '[]'::jsonb,
  website_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_companies_owner_user_id
  ON companies (owner_user_id);

CREATE TABLE IF NOT EXISTS company_capabilities (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'capability',
  evidence_note TEXT,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_capabilities_company_id
  ON company_capabilities (company_id);

CREATE TABLE IF NOT EXISTS company_experience (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  project_title TEXT NOT NULL,
  client_name TEXT,
  sector TEXT,
  delivery_year INTEGER,
  summary TEXT,
  reference_available BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_experience_company_id
  ON company_experience (company_id);

CREATE TABLE IF NOT EXISTS company_documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  uploaded_by_user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'other',
  source_url TEXT,
  extracted_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_documents_company_id
  ON company_documents (company_id);

CREATE TABLE IF NOT EXISTS team_members (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  clerk_user_id TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, clerk_user_id)
);

CREATE INDEX IF NOT EXISTS idx_team_members_clerk_user_id
  ON team_members (clerk_user_id);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
  created_by_user_id TEXT NOT NULL,
  legacy_brief_id TEXT REFERENCES briefs(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  buyer_name TEXT,
  source_url TEXT,
  source_type TEXT NOT NULL DEFAULT 'manual_text',
  deadline_display TEXT,
  deadline_at TIMESTAMPTZ,
  submission_method TEXT,
  status TEXT NOT NULL DEFAULT 'analyzed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opportunities_created_by_user_id
  ON opportunities (created_by_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_opportunities_company_id
  ON opportunities (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS opportunity_requirements (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  rule_text TEXT NOT NULL,
  category TEXT NOT NULL,
  is_waiver BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL,
  reason TEXT,
  supporting_text TEXT,
  page_number INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opportunity_requirements_opportunity_id
  ON opportunity_requirements (opportunity_id);

CREATE TABLE IF NOT EXISTS opportunity_analyses (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  created_by_user_id TEXT NOT NULL,
  decision TEXT NOT NULL,
  decision_reason TEXT NOT NULL,
  deadline_status TEXT NOT NULL,
  analysis_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opportunity_analyses_opportunity_id
  ON opportunity_analyses (opportunity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_opportunity_analyses_user_id
  ON opportunity_analyses (created_by_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bids (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  notes TEXT,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bids_owner_user_id
  ON bids (owner_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bids_opportunity_id
  ON bids (opportunity_id);
