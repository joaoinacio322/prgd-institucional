-- Os eventos anteriores continuam usando a agenda registrada nos campos existentes.
ALTER TABLE events ADD COLUMN day_schedule jsonb
  CHECK (day_schedule IS NULL OR jsonb_typeof(day_schedule) = 'array');
