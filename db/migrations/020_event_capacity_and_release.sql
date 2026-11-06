-- Capacidade vazia representa inscrições sem limite global. Cotas por órgão, se usadas,
-- continuam limites próprios e não ficam públicas.
ALTER TABLE events ALTER COLUMN capacity DROP NOT NULL;

-- A publicação do evento pela GRGD não libera automaticamente os setores.
-- Cada gestor de NSI conclui a liberação para o próprio órgão.
CREATE TABLE event_organization_releases (
  event_id uuid NOT NULL REFERENCES events(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  mode text NOT NULL CHECK (mode IN ('shared','sector')),
  completed_by uuid NOT NULL REFERENCES people(id),
  completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (event_id, organization_id)
);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_organization_releases TO prgd_app;
  END IF;
END $$;
