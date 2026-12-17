-- Credenciamento manual (check-in presencial / desfazimento) em log imutável (append-only).
-- Preserva integralmente a imutabilidade de event_attendances (presença confirmada por código).
CREATE TABLE event_checkin_events (
  id uuid PRIMARY KEY,
  registration_id uuid NOT NULL,
  event_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('checkin', 'undo')),
  actor_id uuid NOT NULL REFERENCES people(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (registration_id, event_id) REFERENCES registrations(id, event_id)
);

CREATE INDEX event_checkin_events_reg_idx
  ON event_checkin_events (registration_id, created_at DESC, id DESC);
CREATE INDEX event_checkin_events_event_idx
  ON event_checkin_events (event_id, created_at DESC);

CREATE TRIGGER event_checkin_events_immutable
  BEFORE UPDATE OR DELETE ON event_checkin_events
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'prgd_app') THEN
    GRANT SELECT, INSERT ON event_checkin_events TO prgd_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON event_checkin_events FROM prgd_app;
  END IF;
END $$;
