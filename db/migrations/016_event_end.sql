-- Eventos legados não recebem uma data de término inventada.
ALTER TABLE events ADD COLUMN ends_at timestamptz;
ALTER TABLE events ADD CONSTRAINT events_end_after_start CHECK(ends_at IS NULL OR ends_at>starts_at);
