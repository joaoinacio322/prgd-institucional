-- Presença é um registro independente da inscrição. Códigos nunca ficam em texto aberto.
CREATE TABLE event_attendance_settings (
  event_id uuid PRIMARY KEY REFERENCES events(id),
  code_hash char(64) NOT NULL,
  code_salt char(32) NOT NULL,
  version integer NOT NULL CHECK(version>0),
  opens_at timestamptz NOT NULL,
  closes_at timestamptz NOT NULL,
  updated_by uuid NOT NULL REFERENCES people(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  finalized_by uuid REFERENCES people(id),
  CHECK(opens_at<closes_at),
  CHECK((finalized_at IS NULL)=(finalized_by IS NULL))
);
ALTER TABLE registrations ADD CONSTRAINT registrations_id_event UNIQUE(id,event_id);
CREATE TABLE event_attendances (
  registration_id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  confirmed_by uuid NOT NULL REFERENCES people(id),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  code_version integer NOT NULL CHECK(code_version>0),
  FOREIGN KEY(registration_id,event_id) REFERENCES registrations(id,event_id)
);
CREATE INDEX event_attendances_event ON event_attendances(event_id);
CREATE TRIGGER attendance_immutable BEFORE UPDATE OR DELETE ON event_attendances
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TABLE event_attendance_attempts (
  event_id uuid NOT NULL REFERENCES events(id),
  person_id uuid NOT NULL REFERENCES people(id),
  failures integer NOT NULL CHECK(failures BETWEEN 0 AND 5),
  window_started_at timestamptz NOT NULL,
  PRIMARY KEY(event_id,person_id)
);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE ON event_attendance_settings,event_attendance_attempts TO prgd_app;
    GRANT SELECT,INSERT ON event_attendances TO prgd_app;
  END IF;
END $$;
