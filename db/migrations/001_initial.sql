-- PRGD — estrutura inicial. Executar somente pelo migrador versionado.
-- Pessoa, identidade de login e vínculo institucional são entidades distintas.
CREATE TABLE organizations (
  id uuid PRIMARY KEY,
  code varchar(30) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sectors (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name varchar(120) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (id, organization_id),
  UNIQUE (organization_id, name)
);
CREATE TABLE people (
  id uuid PRIMARY KEY,
  full_name varchar(150) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identities (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people(id),
  issuer text NOT NULL,
  subject text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (issuer, subject)
);
CREATE TABLE memberships (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sector_id uuid,
  role varchar(20) NOT NULL CHECK (role IN ('admin','grgd','manager')),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked')),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  approved_by uuid REFERENCES people(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (sector_id,organization_id) REFERENCES sectors(id,organization_id),
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CHECK (status <> 'active' OR approved_by IS NOT NULL),
  CHECK (role = 'manager' OR sector_id IS NULL)
);
CREATE INDEX memberships_person ON memberships(person_id);
CREATE TABLE participants (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sector_id uuid NOT NULL,
  work_email varchar(200) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (sector_id,organization_id) REFERENCES sectors(id,organization_id)
);
-- Regra inicial: um e-mail de trabalho ativo por órgão; não identifica login.
CREATE UNIQUE INDEX participants_email ON participants(organization_id,lower(work_email)) WHERE active;
CREATE TABLE events (
  id uuid PRIMARY KEY,
  title varchar(180) NOT NULL,
  description text NOT NULL,
  starts_at timestamptz NOT NULL,
  registration_opens_at timestamptz NOT NULL,
  registration_closes_at timestamptz NOT NULL,
  location varchar(200) NOT NULL,
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 10000),
  status varchar(20) NOT NULL CHECK (status IN ('draft','open','closed','cancelled')),
  audience varchar(20) NOT NULL CHECK (audience IN ('all','restricted')),
  responsible_id uuid NOT NULL REFERENCES people(id),
  created_by uuid NOT NULL REFERENCES people(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (registration_opens_at < registration_closes_at),
  CHECK (registration_closes_at <= starts_at)
);
CREATE TABLE event_organizations (
  event_id uuid NOT NULL REFERENCES events(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  PRIMARY KEY(event_id,organization_id)
);
CREATE TABLE registrations (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL REFERENCES events(id),
  participant_id uuid NOT NULL REFERENCES participants(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sector_id uuid NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  created_by uuid NOT NULL REFERENCES people(id),
  membership_id uuid NOT NULL REFERENCES memberships(id),
  request_key uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES people(id),
  FOREIGN KEY (sector_id,organization_id) REFERENCES sectors(id,organization_id),
  UNIQUE (created_by,request_key),
  CHECK ((status='confirmed' AND cancelled_at IS NULL AND cancelled_by IS NULL)
      OR (status='cancelled' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL))
);
CREATE UNIQUE INDEX registrations_active ON registrations(event_id,participant_id) WHERE status='confirmed';
CREATE INDEX registrations_scope ON registrations(organization_id,sector_id);
CREATE TABLE sessions (
  token_hash char(64) PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people(id),
  identity_id uuid NOT NULL REFERENCES identities(id),
  active_membership_id uuid REFERENCES memberships(id),
  csrf_token varchar(100) NOT NULL,
  authenticated_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE login_flows (
  token_hash char(64) PRIMARY KEY,
  state text NOT NULL,
  nonce text NOT NULL,
  code_verifier text NOT NULL,
  target_person_id uuid REFERENCES people(id),
  expires_at timestamptz NOT NULL
);
CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES people(id),
  membership_id uuid REFERENCES memberships(id),
  organization_id uuid REFERENCES organizations(id),
  action varchar(80) NOT NULL,
  resource_type varchar(60) NOT NULL,
  resource_id uuid,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_created ON audit_events(created_at DESC);
-- Impede alteração/remoção pelo caminho normal; DBA continua sujeito à governança.
CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'O histórico de auditoria permite somente inclusão';
END;
$$;
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
