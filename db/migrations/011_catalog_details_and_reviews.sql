-- Dados complementares ficam vazios até serem informados, preservando os IDs existentes.
ALTER TABLE organizations
  ADD COLUMN cnpj varchar(14) NOT NULL DEFAULT '',
  ADD COLUMN phone varchar(13) NOT NULL DEFAULT '',
  ADD COLUMN address varchar(300) NOT NULL DEFAULT '',
  ADD COLUMN latitude double precision,
  ADD COLUMN longitude double precision,
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0),
  ADD CONSTRAINT organizations_cnpj_format CHECK(cnpj='' OR cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  ADD CONSTRAINT organizations_coordinates CHECK((latitude IS NULL AND longitude IS NULL) OR
    (latitude IS NOT NULL AND longitude IS NOT NULL AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180));
ALTER TABLE sectors
  ADD COLUMN code varchar(30) NOT NULL DEFAULT '',
  ADD COLUMN phone varchar(13) NOT NULL DEFAULT '',
  ADD COLUMN email varchar(200) NOT NULL DEFAULT '',
  ADD COLUMN type varchar(20) CHECK(type IN('diretoria','gerencia','coordenacao')),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
CREATE TABLE catalog_change_requests (
  id uuid PRIMARY KEY,
  resource_type varchar(20) NOT NULL CHECK(resource_type IN('organization','sector')),
  resource_id uuid NOT NULL,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  operation varchar(10) NOT NULL CHECK(operation IN('edit','delete')),
  expected_version integer NOT NULL CHECK(expected_version>0),
  before_data jsonb NOT NULL,
  proposed_data jsonb NOT NULL,
  reason varchar(300) NOT NULL CHECK(length(trim(reason))>=3),
  requested_by uuid NOT NULL REFERENCES people(id),
  requested_membership_id uuid NOT NULL REFERENCES memberships(id),
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK(status IN('pending','approved','rejected','cancelled')),
  reviewed_by uuid REFERENCES people(id),
  review_reason varchar(300),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK((status='pending' AND reviewed_by IS NULL AND review_reason IS NULL AND reviewed_at IS NULL) OR
    (status<>'pending' AND reviewed_by IS NOT NULL AND length(trim(review_reason))>=3 AND reviewed_at IS NOT NULL))
);
CREATE UNIQUE INDEX catalog_change_pending ON catalog_change_requests(resource_type,resource_id) WHERE status='pending';
CREATE INDEX catalog_change_created ON catalog_change_requests(created_at DESC,id DESC);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT ON catalog_change_requests TO prgd_app;
    GRANT UPDATE(status,reviewed_by,review_reason,reviewed_at) ON catalog_change_requests TO prgd_app;
  END IF;
END $$;
