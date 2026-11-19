-- Catálogo de locais/ambientes; nenhum evento ou dado anterior é alterado.
CREATE TABLE event_venues (
  id uuid PRIMARY KEY,
  name varchar(180) NOT NULL CHECK(length(trim(name))>0),
  space varchar(180) NOT NULL CHECK(length(trim(space))>0),
  neighborhood varchar(120), municipality varchar(120), address varchar(500),
  capacity integer CHECK(capacity BETWEEN 0 AND 1000000),
  nature text NOT NULL CHECK(nature IN('estadual','federal','municipal','privado','entidade','outro','nao_informado')),
  administrator varchar(180),
  status text NOT NULL CHECK(status IN('ativo','indisponivel','inativo')),
  chair_count integer CHECK(chair_count BETWEEN 0 AND 1000000),
  microphone_count integer CHECK(microphone_count BETWEEN 0 AND 1000000),
  chair_type varchar(500), usage varchar(1000), dimensions varchar(500), stage_dimensions varchar(500),
  photos_url varchar(2000), contact varchar(500), email varchar(254), notes varchar(4000),
  resources jsonb NOT NULL CHECK(jsonb_typeof(resources)='object'),
  identity_key varchar(64) NOT NULL UNIQUE,
  import_key varchar(64) UNIQUE,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_by uuid NOT NULL REFERENCES people(id), updated_by uuid NOT NULL REFERENCES people(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(NOT(resources->'cadeiras'='false'::jsonb) OR COALESCE(chair_count,0)=0),
  CHECK(NOT(resources->'microfone'='false'::jsonb) OR COALESCE(microphone_count,0)=0)
);
CREATE INDEX event_venues_capacity ON event_venues(status,capacity,id);
CREATE INDEX event_venues_municipality ON event_venues(municipality,nature,id);
CREATE INDEX event_venues_resources ON event_venues USING gin(resources);
