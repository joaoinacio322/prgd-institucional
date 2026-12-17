CREATE TABLE event_programs (
  event_id uuid PRIMARY KEY REFERENCES events(id),
  activities jsonb NOT NULL CHECK (jsonb_typeof(activities)='array' AND jsonb_array_length(activities)<=120),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);

CREATE TABLE event_receipt_deliveries (
  registration_id uuid PRIMARY KEY REFERENCES registrations(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','failed','unavailable')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_receipt_deliveries_pending ON event_receipt_deliveries(updated_at,registration_id)
  WHERE status IN ('pending','sending');
