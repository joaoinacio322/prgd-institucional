-- Refinamentos são cumulativos: órgão E setor (se houver) E cargo (se houver).
ALTER TABLE participants ADD COLUMN job_title varchar(120) NOT NULL DEFAULT '';
CREATE TABLE event_sectors (
  event_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  sector_id uuid NOT NULL,
  PRIMARY KEY(event_id,sector_id),
  FOREIGN KEY(event_id,organization_id) REFERENCES event_organizations(event_id,organization_id),
  FOREIGN KEY(sector_id,organization_id) REFERENCES sectors(id,organization_id)
);
CREATE TABLE event_job_titles (
  event_id uuid NOT NULL REFERENCES events(id),
  job_title varchar(120) NOT NULL,
  PRIMARY KEY(event_id,job_title),
  CHECK(length(trim(job_title))>0)
);
-- Bancos existentes já podem ter o papel da aplicação.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT ON event_sectors,event_job_titles TO prgd_app;
  END IF;
END $$;
