-- ==============================================================================
-- 001_initial_schema.sql
-- Migration: Portfolio CMS Database Foundation & Hardened Security (Phase 1.2.2)
-- Platform: Supabase / PostgreSQL 15+
-- Project Scope: Intended for a dedicated Supabase project for this portfolio.
-- Repeat-Safety: Idempotent (safe to re-run; will not destroy data or duplicate policies/records)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTENSIONS
-- ------------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS
-- ------------------------------------------------------------------------------

-- Function: Automatic updated_at timestamp maintenance
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.handle_updated_at() IS 
  'Trigger function to automatically keep updated_at columns in sync with NOW().';

-- ------------------------------------------------------------------------------
-- 3. CORE AUTHORIZATION TABLE: admin_users
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.admin_users IS 
  'Stores authorized CMS admin IDs mapped to Supabase auth.users accounts.';
COMMENT ON COLUMN public.admin_users.user_id IS 
  'UUID matching auth.users(id). Cascades on user deletion.';

-- Function: Administrator Authorization Checker
-- Marked SECURITY DEFINER and STABLE with fixed search_path to prevent hijacking.
-- Evaluates to FALSE for anonymous sessions (auth.uid() IS NULL).
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = auth.uid()
  );
$$;

COMMENT ON FUNCTION public.is_admin() IS 
  'Returns TRUE if the requesting authenticated user UID exists in admin_users; FALSE otherwise.';

-- ------------------------------------------------------------------------------
-- 4. PORTFOLIO DATA TABLES
-- ------------------------------------------------------------------------------

-- Table B: site_profile (Singleton Profile Record)
-- Privacy Notice: site_profile is publicly readable by design. Store only public professional
-- contact details here. Never store private administrator or recovery email addresses.
CREATE TABLE IF NOT EXISTS public.site_profile (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_primary BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_primary = TRUE) UNIQUE,
  full_name TEXT NOT NULL,
  professional_title TEXT NOT NULL,
  short_bio TEXT,
  about_description TEXT,
  profile_image_path TEXT,
  location TEXT,
  email TEXT,
  resume_file_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.site_profile IS 
  'Stores primary biographical and header information for the portfolio. Publicly readable.';
COMMENT ON COLUMN public.site_profile.is_primary IS 
  'Enforces singleton record pattern via unique constraint CHECK (is_primary = TRUE).';
COMMENT ON COLUMN public.site_profile.email IS 
  'Public professional email address. Do not store private admin or recovery emails here.';

-- Table C: site_settings (Flexible Global Key-Value Config)
CREATE TABLE IF NOT EXISTS public.site_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key TEXT UNIQUE NOT NULL,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.site_settings IS 
  'Global site configurations stored as structured JSONB documents.';

-- Table D: projects
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  short_description TEXT NOT NULL,
  full_description TEXT,
  technologies TEXT[] NOT NULL DEFAULT '{}',
  project_image_path TEXT,
  github_url TEXT,
  live_demo_url TEXT,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.projects IS 
  'Portfolio projects showcase with tags, links, and draft/published workflow.';

-- Table E: skills
CREATE TABLE IF NOT EXISTS public.skills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  proficiency_level INTEGER CHECK (proficiency_level IS NULL OR (proficiency_level >= 0 AND proficiency_level <= 100)),
  display_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.skills IS 
  'Technical and professional skills categorized into toolkit groups.';

-- Table F: experiences
CREATE TABLE IF NOT EXISTS public.experiences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  organization TEXT NOT NULL,
  experience_type TEXT NOT NULL DEFAULT 'work' CHECK (experience_type IN ('education', 'work', 'organization', 'hackathon', 'other')),
  description TEXT,
  start_date DATE,
  end_date DATE,
  currently_active BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT check_experience_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

COMMENT ON TABLE public.experiences IS 
  'Education, hackathon participation, and organization milestones on the Journey timeline.';

-- Table G: achievements
CREATE TABLE IF NOT EXISTS public.achievements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  issuing_organization TEXT NOT NULL,
  description TEXT,
  issue_date DATE,
  credential_url TEXT,
  image_path TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.achievements IS 
  'Certificates, awards, and hackathon honors.';

-- Table H: social_links
CREATE TABLE IF NOT EXISTS public.social_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform TEXT NOT NULL,
  url TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.social_links IS 
  'Public social media and profile links (GitHub, LinkedIn, Email, etc.).';

-- Table I: contact_info
CREATE TABLE IF NOT EXISTS public.contact_info (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_type TEXT NOT NULL,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.contact_info IS 
  'Direct contact data items shown on the contact section or header.';

-- Table J: contact_messages
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_name TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  subject TEXT,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT check_sender_name_len CHECK (char_length(trim(sender_name)) >= 2 AND char_length(sender_name) <= 100),
  CONSTRAINT check_sender_email_fmt CHECK (sender_email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' AND char_length(sender_email) <= 255),
  CONSTRAINT check_message_len CHECK (char_length(trim(message)) >= 5 AND char_length(message) <= 5000)
);

COMMENT ON TABLE public.contact_messages IS 
  'Visitor inquiries submitted through the contact form. Privately accessible only to administrators.';

-- ------------------------------------------------------------------------------
-- 5. INDEXES (Performance & Sorting)
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_projects_status_order ON public.projects (status, display_order);
CREATE INDEX IF NOT EXISTS idx_projects_slug ON public.projects (slug);
CREATE INDEX IF NOT EXISTS idx_skills_category_order ON public.skills (category, display_order);
CREATE INDEX IF NOT EXISTS idx_skills_status ON public.skills (status);
CREATE INDEX IF NOT EXISTS idx_experiences_type_order ON public.experiences (experience_type, display_order);
CREATE INDEX IF NOT EXISTS idx_experiences_status ON public.experiences (status);
CREATE INDEX IF NOT EXISTS idx_achievements_order ON public.achievements (display_order);
CREATE INDEX IF NOT EXISTS idx_achievements_status ON public.achievements (status);
CREATE INDEX IF NOT EXISTS idx_social_links_order ON public.social_links (display_order) WHERE is_visible = TRUE;
CREATE INDEX IF NOT EXISTS idx_contact_info_order ON public.contact_info (display_order) WHERE is_visible = TRUE;
CREATE INDEX IF NOT EXISTS idx_contact_messages_created ON public.contact_messages (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contact_messages_unread ON public.contact_messages (is_read) WHERE is_read = FALSE;

-- ------------------------------------------------------------------------------
-- 6. TRIGGERS (Automated updated_at Timestamps)
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trigger_site_profile_updated ON public.site_profile;
CREATE TRIGGER trigger_site_profile_updated
  BEFORE UPDATE ON public.site_profile
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trigger_site_settings_updated ON public.site_settings;
CREATE TRIGGER trigger_site_settings_updated
  BEFORE UPDATE ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trigger_projects_updated ON public.projects;
CREATE TRIGGER trigger_projects_updated
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trigger_skills_updated ON public.skills;
CREATE TRIGGER trigger_skills_updated
  BEFORE UPDATE ON public.skills
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trigger_experiences_updated ON public.experiences;
CREATE TRIGGER trigger_experiences_updated
  BEFORE UPDATE ON public.experiences
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trigger_achievements_updated ON public.achievements;
CREATE TRIGGER trigger_achievements_updated
  BEFORE UPDATE ON public.achievements
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trigger_social_links_updated ON public.social_links;
CREATE TRIGGER trigger_social_links_updated
  BEFORE UPDATE ON public.social_links
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trigger_contact_info_updated ON public.contact_info;
CREATE TRIGGER trigger_contact_info_updated
  BEFORE UPDATE ON public.contact_info
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ------------------------------------------------------------------------------
-- 7. EXPLICIT SCHEMA AND TABLE GRANTS (Least Privilege Principle)
-- Table privileges are evaluated by PostgreSQL before RLS policies.
-- ------------------------------------------------------------------------------

-- Project Scope & Granular Privilege Reset:
-- This migration is designed for a dedicated Supabase project. To avoid unintended
-- side-effects on unrelated extensions or pre-existing objects in shared databases,
-- we explicitly revoke all privileges on project-owned tables and functions from
-- the PUBLIC pseudo-role, anon, and authenticated roles:
REVOKE ALL ON TABLE 
  public.admin_users,
  public.site_profile,
  public.site_settings,
  public.projects,
  public.skills,
  public.experiences,
  public.achievements,
  public.social_links,
  public.contact_info,
  public.contact_messages
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated;

-- Ensure schema usage
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Grant EXECUTE on functions
-- public.is_admin() is granted to both anon and authenticated as defense-in-depth:
-- It returns FALSE for anon (auth.uid() is NULL) and never leaks table data or allows elevation.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_updated_at() TO authenticated, service_role;

-- Public Visitor (anon) Table Grants:
-- Read-only on public content tables; write-only (INSERT) on contact_messages
GRANT SELECT ON public.site_profile TO anon;
GRANT SELECT ON public.site_settings TO anon;
GRANT SELECT ON public.projects TO anon;
GRANT SELECT ON public.skills TO anon;
GRANT SELECT ON public.experiences TO anon;
GRANT SELECT ON public.achievements TO anon;
GRANT SELECT ON public.social_links TO anon;
GRANT SELECT ON public.contact_info TO anon;
GRANT INSERT ON public.contact_messages TO anon;
-- NOTE: anon has NO access (SELECT, INSERT, UPDATE, DELETE) to admin_users.
-- NOTE: anon has NO access (SELECT, UPDATE, DELETE) to contact_messages.

-- Authenticated (CMS User) Table Grants:
-- Read-only on admin_users (RLS further restricts to reading only own record)
GRANT SELECT ON public.admin_users TO authenticated;
-- Content CRUD (RLS enforces that only is_admin() users can execute writes and draft reads)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_profile TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.skills TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.experiences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.achievements TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.social_links TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contact_info TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contact_messages TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- Architecture Note:
-- Public and Administrator SELECT policies are cleanly separated:
-- 1. Public policies apply to (anon, authenticated) and check ONLY published/visible flags.
--    Anonymous requests NEVER invoke public.is_admin(), eliminating function overhead and permission errors.
-- 2. Administrator policies apply ONLY TO authenticated and evaluate public.is_admin().
-- ------------------------------------------------------------------------------

-- Enable RLS on every table
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_info ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- A. admin_users Policies (Hardened)
-- In this initial version, admin_users is strictly read-only through the API.
-- No API-level INSERT or DELETE policies exist. Admins are added manually via SQL.
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can view admin_users" ON public.admin_users;
DROP POLICY IF EXISTS "Admins can insert admin_users" ON public.admin_users;
DROP POLICY IF EXISTS "Admins can delete admin_users" ON public.admin_users;
DROP POLICY IF EXISTS "Authenticated users can read own admin record" ON public.admin_users;

-- Authenticated users may only verify whether their OWN user_id is in admin_users
CREATE POLICY "Authenticated users can read own admin record"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- ------------------------------------------------------------------------------
-- B. site_profile Policies
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view primary profile" ON public.site_profile;
DROP POLICY IF EXISTS "Admins can insert profile" ON public.site_profile;
DROP POLICY IF EXISTS "Admins can update profile" ON public.site_profile;
DROP POLICY IF EXISTS "Admins can delete profile" ON public.site_profile;

CREATE POLICY "Public can view primary profile"
  ON public.site_profile
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

CREATE POLICY "Admins can insert profile"
  ON public.site_profile
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update profile"
  ON public.site_profile
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete profile"
  ON public.site_profile
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- C. site_settings Policies (Separated Public / Admin SELECT)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view public settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admins can view all settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admins can insert settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admins can update settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admins can delete settings" ON public.site_settings;

CREATE POLICY "Public can view public settings"
  ON public.site_settings
  FOR SELECT
  TO anon, authenticated
  USING (is_public = TRUE);

CREATE POLICY "Admins can view all settings"
  ON public.site_settings
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert settings"
  ON public.site_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update settings"
  ON public.site_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete settings"
  ON public.site_settings
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- D. projects Policies (Separated Public / Admin SELECT)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published projects" ON public.projects;
DROP POLICY IF EXISTS "Admins can view all projects" ON public.projects;
DROP POLICY IF EXISTS "Admins can insert projects" ON public.projects;
DROP POLICY IF EXISTS "Admins can update projects" ON public.projects;
DROP POLICY IF EXISTS "Admins can delete projects" ON public.projects;

CREATE POLICY "Public can view published projects"
  ON public.projects
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

CREATE POLICY "Admins can view all projects"
  ON public.projects
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert projects"
  ON public.projects
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update projects"
  ON public.projects
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete projects"
  ON public.projects
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- E. skills Policies (Separated Public / Admin SELECT)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published skills" ON public.skills;
DROP POLICY IF EXISTS "Admins can view all skills" ON public.skills;
DROP POLICY IF EXISTS "Admins can insert skills" ON public.skills;
DROP POLICY IF EXISTS "Admins can update skills" ON public.skills;
DROP POLICY IF EXISTS "Admins can delete skills" ON public.skills;

CREATE POLICY "Public can view published skills"
  ON public.skills
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

CREATE POLICY "Admins can view all skills"
  ON public.skills
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert skills"
  ON public.skills
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update skills"
  ON public.skills
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete skills"
  ON public.skills
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- F. experiences Policies (Separated Public / Admin SELECT)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published experiences" ON public.experiences;
DROP POLICY IF EXISTS "Admins can view all experiences" ON public.experiences;
DROP POLICY IF EXISTS "Admins can insert experiences" ON public.experiences;
DROP POLICY IF EXISTS "Admins can update experiences" ON public.experiences;
DROP POLICY IF EXISTS "Admins can delete experiences" ON public.experiences;

CREATE POLICY "Public can view published experiences"
  ON public.experiences
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

CREATE POLICY "Admins can view all experiences"
  ON public.experiences
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert experiences"
  ON public.experiences
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update experiences"
  ON public.experiences
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete experiences"
  ON public.experiences
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- G. achievements Policies (Separated Public / Admin SELECT)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published achievements" ON public.achievements;
DROP POLICY IF EXISTS "Admins can view all achievements" ON public.achievements;
DROP POLICY IF EXISTS "Admins can insert achievements" ON public.achievements;
DROP POLICY IF EXISTS "Admins can update achievements" ON public.achievements;
DROP POLICY IF EXISTS "Admins can delete achievements" ON public.achievements;

CREATE POLICY "Public can view published achievements"
  ON public.achievements
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

CREATE POLICY "Admins can view all achievements"
  ON public.achievements
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert achievements"
  ON public.achievements
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update achievements"
  ON public.achievements
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete achievements"
  ON public.achievements
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- H. social_links Policies (Separated Public / Admin SELECT)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view visible social links" ON public.social_links;
DROP POLICY IF EXISTS "Admins can view all social links" ON public.social_links;
DROP POLICY IF EXISTS "Admins can insert social links" ON public.social_links;
DROP POLICY IF EXISTS "Admins can update social links" ON public.social_links;
DROP POLICY IF EXISTS "Admins can delete social links" ON public.social_links;

CREATE POLICY "Public can view visible social links"
  ON public.social_links
  FOR SELECT
  TO anon, authenticated
  USING (is_visible = TRUE);

CREATE POLICY "Admins can view all social links"
  ON public.social_links
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert social links"
  ON public.social_links
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update social links"
  ON public.social_links
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete social links"
  ON public.social_links
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- I. contact_info Policies (Separated Public / Admin SELECT)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view visible contact info" ON public.contact_info;
DROP POLICY IF EXISTS "Admins can view all contact info" ON public.contact_info;
DROP POLICY IF EXISTS "Admins can insert contact info" ON public.contact_info;
DROP POLICY IF EXISTS "Admins can update contact info" ON public.contact_info;
DROP POLICY IF EXISTS "Admins can delete contact info" ON public.contact_info;

CREATE POLICY "Public can view visible contact info"
  ON public.contact_info
  FOR SELECT
  TO anon, authenticated
  USING (is_visible = TRUE);

CREATE POLICY "Admins can view all contact info"
  ON public.contact_info
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert contact info"
  ON public.contact_info
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update contact info"
  ON public.contact_info
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete contact info"
  ON public.contact_info
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- J. contact_messages Policies
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public visitors can submit contact messages" ON public.contact_messages;
DROP POLICY IF EXISTS "Admins can view contact messages" ON public.contact_messages;
DROP POLICY IF EXISTS "Admins can update contact messages" ON public.contact_messages;
DROP POLICY IF EXISTS "Admins can delete contact messages" ON public.contact_messages;

-- Visitors can submit validated messages (INSERT only)
CREATE POLICY "Public visitors can submit contact messages"
  ON public.contact_messages
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(trim(sender_name)) >= 2 AND
    char_length(sender_name) <= 100 AND
    sender_email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' AND
    char_length(sender_email) <= 255 AND
    char_length(trim(message)) >= 5 AND
    char_length(message) <= 5000
  );

-- Only authorized administrators can read visitor inquiries
CREATE POLICY "Admins can view contact messages"
  ON public.contact_messages
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Only authorized administrators can mark as read / update
CREATE POLICY "Admins can update contact messages"
  ON public.contact_messages
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Only authorized administrators can delete messages
CREATE POLICY "Admins can delete contact messages"
  ON public.contact_messages
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 9. STORAGE SETUP
-- Storage buckets and policies will be configured separately
-- through the Supabase Dashboard.
-- ------------------------------------------------------------------------------
-- 10. SAFE INITIAL SEED DATA
-- Idempotency Strategy: Fixed Seed UUIDs (UUIDv4-formatted)
--
-- Why Fixed Seed UUIDs (UUIDv4-formatted) are used:
-- - All initial seed records are assigned predetermined, constant identifiers formatted as UUIDv4.
-- - ON CONFLICT clauses target unique keys or the primary key (id).
-- - Re-running the migration does NOT duplicate existing seed records.
-- - Existing seed records that were edited through the CMS are NOT overwritten (DO NOTHING).
-- - NOTE ON DELETIONS: If a seed record is deliberately deleted through the CMS, re-running
--   this migration in the future will insert it again, because its primary key will no longer
--   exist in the table. To permanently hide content without risk of re-insertion on migration
--   re-runs, mark status = 'draft' or is_visible = FALSE.
-- - No artificial unique constraints are added to user tables, preserving full flexibility
--   for legitimate future records (e.g. multiple links per platform, multiple experiences at same org).
-- - Safety Hardening: Placeholder contact emails and missing resume links are set to NULL.
-- - Generic root profile URLs are saved with is_visible = FALSE.
-- ------------------------------------------------------------------------------

-- Profile Singleton Seed
INSERT INTO public.site_profile (
  id,
  is_primary,
  full_name,
  professional_title,
  short_bio,
  about_description,
  profile_image_path,
  location,
  email,
  resume_file_path
) VALUES (
  '00000000-0000-4000-8000-000000000001'::uuid,
  TRUE,
  'Syed Ifrat Hasan Mahin',
  'Computer Science Student & Aspiring Software Developer',
  'I enjoy turning ideas into useful digital experiences. Currently exploring software development, backend systems, and the technologies that make products work.',
  'I’m a CSE student at the National Institute of Textile Engineering and Research (NITER), affiliated with the University of Dhaka. My interests span software engineering, web technologies, backend development, and building practical solutions. I like learning by creating projects, collaborating with teams, and improving a little with every iteration.',
  'assets/profile-placeholder.svg',
  'Bangladesh',
  NULL, -- Real contact email will be configured in CMS prior to publication
  NULL  -- Real resume PDF will be uploaded to portfolio-resume bucket prior to publication
) ON CONFLICT (is_primary) DO NOTHING;

-- Site Settings Seed
INSERT INTO public.site_settings (id, setting_key, setting_value, is_public) VALUES
  ('00000000-0000-4000-8000-000000000011'::uuid, 'theme_default', '"dark"'::jsonb, TRUE),
  ('00000000-0000-4000-8000-000000000012'::uuid, 'open_to_opportunities', 'true'::jsonb, TRUE),
  ('00000000-0000-4000-8000-000000000013'::uuid, 'contact_form_enabled', 'true'::jsonb, TRUE)
ON CONFLICT (setting_key) DO NOTHING;

-- Projects Seed
INSERT INTO public.projects (id, title, slug, short_description, full_description, technologies, featured, display_order, status) VALUES
  (
    '00000000-0000-4000-8000-000000000021'::uuid,
    'BuildWise',
    'buildwise',
    'A real-estate and construction ecosystem concept combining project discovery, service connections, and parametric cost estimation.',
    'A three-tier construction marketplace and parametric cost estimation platform concept for Bangladesh. The planned ecosystem connects customers, developers, and construction services while helping users estimate project costs.',
    ARRAY['React', 'Django REST', 'MySQL', 'REST API'],
    TRUE,
    1,
    'published'
  ),
  (
    '00000000-0000-4000-8000-000000000022'::uuid,
    'UniClubs',
    'uniclubs',
    'A university club management system concept for organizing clubs, memberships, and administrative workflows.',
    'A university club management system designed to support club operations, membership workflows, and role-based administration.',
    ARRAY['Flutter', 'Node.js', 'Express', 'MySQL', 'JWT'],
    FALSE,
    2,
    'published'
  ),
  (
    '00000000-0000-4000-8000-000000000023'::uuid,
    'Orbit Shift: Deep Space Operator',
    'orbitshift',
    'A browser-based space mission simulator developed for NASA Space Apps Challenge, centered on mission resources and decision-making.',
    'A browser-based deep-space mission simulator created with Team SpaceOut for NASA Space Apps Challenge. Players manage mission resources and make decisions during a simulated journey.',
    ARRAY['JavaScript', 'Browser simulation', 'Team collaboration'],
    FALSE,
    3,
    'published'
  )
ON CONFLICT (slug) DO NOTHING;

-- Skills Seed (22 Skills with Fixed Seed UUIDs, UUIDv4-formatted)
INSERT INTO public.skills (id, name, category, display_order, status) VALUES
  ('00000000-0000-4000-8000-000000000101'::uuid, 'C', 'Languages', 1, 'published'),
  ('00000000-0000-4000-8000-000000000102'::uuid, 'C++', 'Languages', 2, 'published'),
  ('00000000-0000-4000-8000-000000000103'::uuid, 'Java', 'Languages', 3, 'published'),
  ('00000000-0000-4000-8000-000000000104'::uuid, 'Python', 'Languages', 4, 'published'),
  ('00000000-0000-4000-8000-000000000105'::uuid, 'JavaScript', 'Languages', 5, 'published'),
  ('00000000-0000-4000-8000-000000000106'::uuid, 'Dart', 'Languages', 6, 'published'),
  ('00000000-0000-4000-8000-000000000107'::uuid, 'HTML5', 'Frontend', 1, 'published'),
  ('00000000-0000-4000-8000-000000000108'::uuid, 'CSS3', 'Frontend', 2, 'published'),
  ('00000000-0000-4000-8000-000000000109'::uuid, 'JavaScript', 'Frontend', 3, 'published'),
  ('00000000-0000-4000-8000-000000000110'::uuid, 'Flutter', 'Frontend', 4, 'published'),
  ('00000000-0000-4000-8000-000000000111'::uuid, 'Responsive UI', 'Frontend', 5, 'published'),
  ('00000000-0000-4000-8000-000000000112'::uuid, 'Node.js', 'Backend & Database', 1, 'published'),
  ('00000000-0000-4000-8000-000000000113'::uuid, 'Express', 'Backend & Database', 2, 'published'),
  ('00000000-0000-4000-8000-000000000114'::uuid, 'Django', 'Backend & Database', 3, 'published'),
  ('00000000-0000-4000-8000-000000000115'::uuid, 'MySQL', 'Backend & Database', 4, 'published'),
  ('00000000-0000-4000-8000-000000000116'::uuid, 'REST APIs', 'Backend & Database', 5, 'published'),
  ('00000000-0000-4000-8000-000000000117'::uuid, 'Git', 'Tools & Concepts', 1, 'published'),
  ('00000000-0000-4000-8000-000000000118'::uuid, 'GitHub', 'Tools & Concepts', 2, 'published'),
  ('00000000-0000-4000-8000-000000000119'::uuid, 'VS Code', 'Tools & Concepts', 3, 'published'),
  ('00000000-0000-4000-8000-000000000120'::uuid, 'OOP', 'Tools & Concepts', 4, 'published'),
  ('00000000-0000-4000-8000-000000000121'::uuid, 'DSA', 'Tools & Concepts', 5, 'published'),
  ('00000000-0000-4000-8000-000000000122'::uuid, 'JWT', 'Tools & Concepts', 6, 'published')
ON CONFLICT (id) DO NOTHING;

-- Experiences Seed (3 Experiences with Fixed Seed UUIDs, UUIDv4-formatted)
INSERT INTO public.experiences (id, title, organization, experience_type, description, currently_active, display_order, status) VALUES
  (
    '00000000-0000-4000-8000-000000000201'::uuid,
    'B.Sc. in Computer Science & Engineering',
    'National Institute of Textile Engineering and Research (NITER) · University of Dhaka',
    'education',
    'Undergraduate computer science and engineering coursework, research, and project development.',
    TRUE,
    1,
    'published'
  ),
  (
    '00000000-0000-4000-8000-000000000202'::uuid,
    'NASA Space Apps Challenge',
    'NASA Space Apps Challenge (Team SpaceOut)',
    'hackathon',
    'Collaborated with Team SpaceOut on Orbit Shift, a deep-space mission simulation project.',
    FALSE,
    2,
    'published'
  ),
  (
    '00000000-0000-4000-8000-000000000203'::uuid,
    'Assistant Secretary',
    'NITER Science Society',
    'organization',
    'Student organization leadership, event coordination, and technology initiatives.',
    TRUE,
    3,
    'published'
  )
ON CONFLICT (id) DO NOTHING;

-- Social Links Seed (Fixed Seed UUIDs, UUIDv4-formatted; is_visible = FALSE prevents publishing dummy URLs)
INSERT INTO public.social_links (id, platform, url, display_order, is_visible) VALUES
  ('00000000-0000-4000-8000-000000000301'::uuid, 'GitHub', '', 1, FALSE),
  ('00000000-0000-4000-8000-000000000302'::uuid, 'LinkedIn', '', 2, FALSE)
ON CONFLICT (id) DO NOTHING;

-- Contact Info Seed (Fixed Seed UUIDs, UUIDv4-formatted; email hidden until customized)
INSERT INTO public.contact_info (id, contact_type, label, value, display_order, is_visible) VALUES
  ('00000000-0000-4000-8000-000000000401'::uuid, 'email', 'Email', '', 1, FALSE),
  ('00000000-0000-4000-8000-000000000402'::uuid, 'location', 'Location', 'Bangladesh', 2, TRUE)
ON CONFLICT (id) DO NOTHING;
