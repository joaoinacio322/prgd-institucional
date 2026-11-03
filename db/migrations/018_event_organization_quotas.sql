-- Cotas opcionais por órgão; eventos anteriores continuam com vagas compartilhadas.
ALTER TABLE events ADD COLUMN organization_quota_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD CONSTRAINT event_quota_restricted CHECK (NOT organization_quota_enabled OR audience='restricted');

CREATE TABLE event_organization_quotas (
  event_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 10000),
  PRIMARY KEY (event_id, organization_id),
  FOREIGN KEY (event_id, organization_id) REFERENCES event_organizations(event_id, organization_id)
);

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,DELETE ON event_organization_quotas TO prgd_app;
  END IF;
END $$;
