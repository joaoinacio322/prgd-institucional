CREATE TABLE event_showcases (
  event_id uuid PRIMARY KEY REFERENCES events(id),
  slug text UNIQUE NOT NULL,
  draft jsonb NOT NULL,
  published jsonb,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);
