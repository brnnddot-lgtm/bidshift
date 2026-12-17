-- 004_phase2_company_dna.sql
-- Phase 2: Company DNA, 5-step onboarding draft & completeness tracking,
-- rich capabilities/experience/documents/personnel fields, and analysis profile snapshots.

ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS logo_object_key TEXT,
  ADD COLUMN IF NOT EXISTS logo_file_name TEXT,
  ADD COLUMN IF NOT EXISTS logo_mime_type TEXT,
  ADD COLUMN IF NOT EXISTS business_type TEXT,
  ADD COLUMN IF NOT EXISTS legal_structure TEXT,
  ADD COLUMN IF NOT EXISTS registration_country TEXT,
  ADD COLUMN IF NOT EXISTS registration_number TEXT,
  ADD COLUMN IF NOT EXISTS founded_year INTEGER,
  ADD COLUMN IF NOT EXISTS employee_count TEXT,
  ADD COLUMN IF NOT EXISTS business_address TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS contact_name TEXT,
  ADD COLUMN IF NOT EXISTS contact_email TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS primary_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS secondary_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS custom_service_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS industries_served JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS technical_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS delivery_capacity TEXT,
  ADD COLUMN IF NOT EXISTS remote_available BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS onsite_available BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS geographic_coverage JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS preferred_contract_min INTEGER,
  ADD COLUMN IF NOT EXISTS preferred_contract_max INTEGER,
  ADD COLUMN IF NOT EXISTS preferred_contract_currency TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS supported_project_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS onboarding_status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS onboarding_step INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS completed_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS skipped_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS profile_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

ALTER TABLE company_capabilities
  ADD COLUMN IF NOT EXISTS service_tier TEXT,
  ADD COLUMN IF NOT EXISTS custom_category TEXT,
  ADD COLUMN IF NOT EXISTS issuer TEXT,
  ADD COLUMN IF NOT EXISTS issued_at DATE,
  ADD COLUMN IF NOT EXISTS expires_at DATE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE company_experience
  ADD COLUMN IF NOT EXISTS industry TEXT,
  ADD COLUMN IF NOT EXISTS location TEXT,
  ADD COLUMN IF NOT EXISTS contract_value INTEGER,
  ADD COLUMN IF NOT EXISTS contract_currency TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS value_confidential BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS start_date DATE,
  ADD COLUMN IF NOT EXISTS completion_date DATE,
  ADD COLUMN IF NOT EXISTS technologies JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS services_delivered JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS portfolio_url TEXT,
  ADD COLUMN IF NOT EXISTS supporting_document_id TEXT,
  ADD COLUMN IF NOT EXISTS reference_contact_name TEXT,
  ADD COLUMN IF NOT EXISTS reference_contact_email TEXT,
  ADD COLUMN IF NOT EXISTS reference_contact_role TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE company_documents
  ADD COLUMN IF NOT EXISTS custom_category TEXT,
  ADD COLUMN IF NOT EXISTS file_name TEXT,
  ADD COLUMN IF NOT EXISTS mime_type TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT,
  ADD COLUMN IF NOT EXISTS object_key TEXT,
  ADD COLUMN IF NOT EXISTS issue_date DATE,
  ADD COLUMN IF NOT EXISTS expiration_date DATE,
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE team_members
  ALTER COLUMN clerk_user_id DROP NOT NULL;

ALTER TABLE team_members
  DROP CONSTRAINT IF EXISTS team_members_company_id_clerk_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_team_members_company_clerk_unique
  ON team_members (company_id, clerk_user_id)
  WHERE clerk_user_id IS NOT NULL;

ALTER TABLE team_members
  ADD COLUMN IF NOT EXISTS record_kind TEXT NOT NULL DEFAULT 'personnel',
  ADD COLUMN IF NOT EXISTS has_workspace_access BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS full_name TEXT,
  ADD COLUMN IF NOT EXISTS professional_role TEXT,
  ADD COLUMN IF NOT EXISTS expertise JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS years_experience INTEGER,
  ADD COLUMN IF NOT EXISTS qualifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS certifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS languages JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS portfolio_url TEXT,
  ADD COLUMN IF NOT EXISTS cv_document_id TEXT,
  ADD COLUMN IF NOT EXISTS cv_object_key TEXT,
  ADD COLUMN IF NOT EXISTS cv_file_name TEXT,
  ADD COLUMN IF NOT EXISTS cv_mime_type TEXT,
  ADD COLUMN IF NOT EXISTS photo_object_key TEXT,
  ADD COLUMN IF NOT EXISTS photo_file_name TEXT,
  ADD COLUMN IF NOT EXISTS photo_mime_type TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE briefs
  ADD COLUMN IF NOT EXISTS company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS profile_version INTEGER,
  ADD COLUMN IF NOT EXISTS profile_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS evaluation_version INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_briefs_company_id
  ON briefs (company_id, created_at DESC);

ALTER TABLE opportunity_analyses
  ADD COLUMN IF NOT EXISTS profile_version INTEGER,
  ADD COLUMN IF NOT EXISTS profile_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS evaluation_version INTEGER NOT NULL DEFAULT 1;
