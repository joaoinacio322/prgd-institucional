ALTER TABLE events
  ADD COLUMN ticket_check_in_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN rotating_attendance_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE registrations ADD COLUMN ticket_credential uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX registrations_ticket_credential_idx ON registrations(ticket_credential);
