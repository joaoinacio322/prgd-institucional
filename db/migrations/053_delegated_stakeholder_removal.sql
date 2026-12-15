DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT DELETE ON stakeholders TO prgd_app;
  END IF;
END $$;
