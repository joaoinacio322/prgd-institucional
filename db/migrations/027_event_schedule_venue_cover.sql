ALTER TABLE events
  ADD COLUMN additional_days text[] NOT NULL DEFAULT '{}',
  ADD COLUMN venue_id uuid REFERENCES event_venues(id),
  ADD COLUMN venue_address text,
  ADD COLUMN cover_image text CHECK (length(cover_image) <= 120000);
