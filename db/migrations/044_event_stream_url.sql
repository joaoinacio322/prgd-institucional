-- 044: Link de transmissão / sala virtual para eventos online e híbridos
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS stream_url TEXT;
