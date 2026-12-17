CREATE TABLE IF NOT EXISTS sector_catalog_definitions (
  id uuid PRIMARY KEY,
  code varchar(16) NOT NULL UNIQUE,
  name varchar(120) NOT NULL,
  area varchar(120) NOT NULL DEFAULT 'Governança Digital e TIC',
  description text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE sectors
  ADD COLUMN IF NOT EXISTS catalog_id uuid REFERENCES sector_catalog_definitions(id),
  ADD COLUMN IF NOT EXISTS responsible_name varchar(150) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS responsible_role varchar(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS responsible_phone varchar(30) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS responsible_email varchar(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS employment_type varchar(20) NOT NULL DEFAULT 'proprio'
    CHECK (employment_type IN ('proprio','cedido')),
  ADD COLUMN IF NOT EXISTS origin_org varchar(120) NOT NULL DEFAULT '';

-- Backfill deduplicated catalog entries from existing sectors rows
DO $$
DECLARE
  rec RECORD;
  norm_code text;
  cat_id uuid;
BEGIN
  FOR rec IN
    SELECT DISTINCT ON (
      upper(coalesce(nullif(trim(code), ''), nullif(left(regexp_replace(name, '[^A-Za-z0-9]', '', 'g'), 10), ''), 'SETOR'))
    )
      id,
      upper(coalesce(nullif(trim(code), ''), nullif(left(regexp_replace(name, '[^A-Za-z0-9]', '', 'g'), 10), ''), 'SETOR')) AS derived_code,
      name,
      active
    FROM sectors
    ORDER BY
      upper(coalesce(nullif(trim(code), ''), nullif(left(regexp_replace(name, '[^A-Za-z0-9]', '', 'g'), 10), ''), 'SETOR')),
      active DESC,
      id ASC
  LOOP
    norm_code := left(rec.derived_code, 16);
    SELECT id INTO cat_id FROM sector_catalog_definitions WHERE upper(code) = norm_code LIMIT 1;
    IF cat_id IS NULL THEN
      INSERT INTO sector_catalog_definitions (id, code, name, area, description, active)
      VALUES (
        rec.id,
        norm_code,
        rec.name,
        'Governança Digital e TIC',
        'Setor institucional cadastrado no catálogo único do PRGD.',
        rec.active
      )
      ON CONFLICT (code) DO NOTHING;
    END IF;
  END LOOP;

  UPDATE sectors s
  SET catalog_id = d.id
  FROM sector_catalog_definitions d
  WHERE s.catalog_id IS NULL
    AND upper(d.code) = left(
      upper(coalesce(nullif(trim(s.code), ''), nullif(left(regexp_replace(s.name, '[^A-Za-z0-9]', '', 'g'), 10), ''), 'SETOR')),
      16
    );
END $$;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE ON sector_catalog_definitions TO prgd_app;
  END IF;
END $$;
