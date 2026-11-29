CREATE TABLE event_public_pages (
  event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug)<=100),
  visible boolean NOT NULL DEFAULT false,
  description text NOT NULL,
  location text NOT NULL,
  organizer text NOT NULL,
  contact text,
  accent text NOT NULL CHECK (accent ~ '^#[0-9a-fA-F]{6}$'),
  cover_image text,
  logo_image text,
  use_card_cover boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1
);
