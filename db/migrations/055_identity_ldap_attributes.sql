ALTER TABLE identities
  ADD COLUMN IF NOT EXISTS ldap_org_code varchar(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ldap_job_title varchar(120) NOT NULL DEFAULT '';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'prgd_app') THEN
    GRANT UPDATE (institutional_email, ldap_org_code, ldap_job_title) ON identities TO prgd_app;
  END IF;
END $$;
