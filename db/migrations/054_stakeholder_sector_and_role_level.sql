DO $$ BEGIN
  IF to_regclass('public.stakeholders') IS NOT NULL THEN
    ALTER TABLE stakeholders
      ADD COLUMN IF NOT EXISTS sector_id uuid REFERENCES sectors(id),
      ADD COLUMN IF NOT EXISTS role_level varchar(40) NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS job_title varchar(120) NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS phone varchar(30) NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS email varchar(200) NOT NULL DEFAULT '';
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'prgd_app') THEN
      GRANT UPDATE (doe_monitored, sector_id, role_level, job_title, phone, email) ON stakeholders TO prgd_app;
    END IF;
  END IF;
END $$;
