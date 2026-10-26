ALTER TABLE events ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
CREATE TABLE event_profiles (
  event_id uuid NOT NULL REFERENCES events(id),
  profile varchar(30) NOT NULL CHECK(profile IN('admin','grgd','nsi_manager','sector_manager')),
  PRIMARY KEY(event_id,profile)
);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,DELETE ON event_profiles TO prgd_app;
    GRANT DELETE ON event_organizations,event_sectors,event_job_titles TO prgd_app;
  END IF;
END $$;
