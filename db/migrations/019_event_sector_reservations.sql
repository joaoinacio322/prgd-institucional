-- Reservas setoriais integram a cota do órgão; inscrições identificam o saldo consumido.
ALTER TABLE events ADD COLUMN allocation_version integer NOT NULL DEFAULT 0;
CREATE TABLE event_sector_reservations (
  event_id uuid NOT NULL REFERENCES events(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sector_id uuid NOT NULL,
  capacity integer NOT NULL DEFAULT 0 CHECK (capacity BETWEEN 0 AND 10000),
  updated_by uuid REFERENCES people(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, sector_id),
  FOREIGN KEY (sector_id, organization_id) REFERENCES sectors(id, organization_id)
);
ALTER TABLE registrations ADD COLUMN registration_quota_sector_id uuid;
ALTER TABLE registrations ADD CONSTRAINT registrations_sector_reservation
  FOREIGN KEY (event_id, registration_quota_sector_id)
  REFERENCES event_sector_reservations(event_id, sector_id);
CREATE INDEX registrations_reserved_quota ON registrations(event_id, registration_quota_sector_id)
  WHERE status='confirmed' AND registration_quota_sector_id IS NOT NULL;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE ON event_sector_reservations TO prgd_app;
  END IF;
END $$;
