DO $$ BEGIN
  IF to_regclass('public.stakeholders') IS NOT NULL THEN
    ALTER TABLE stakeholders
      ADD COLUMN IF NOT EXISTS doe_monitored boolean NOT NULL DEFAULT true;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'prgd_app') THEN
      GRANT UPDATE (doe_monitored) ON stakeholders TO prgd_app;
    END IF;
  END IF;
END $$;
