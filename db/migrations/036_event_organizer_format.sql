ALTER TABLE events ADD COLUMN event_format text
  CHECK (event_format IN ('presencial', 'online', 'hibrido'));
