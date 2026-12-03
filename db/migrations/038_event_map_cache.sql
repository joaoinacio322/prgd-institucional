-- Cache por endereço publicado e integração, sem guardar consultas nem dados de visitantes.
CREATE TABLE event_map_cache (
  address_key text PRIMARY KEY,
  requested_at timestamptz NOT NULL DEFAULT now(),
  retry_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'ready', 'not_found', 'unavailable')),
  pin jsonb,
  CHECK ((status = 'ready') = (pin IS NOT NULL))
);
CREATE INDEX event_map_cache_requested_at ON event_map_cache(requested_at);
