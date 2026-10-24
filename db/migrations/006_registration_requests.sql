-- Dados profissionais declarados não conferem vínculo institucional.
CREATE TABLE professional_profiles (
  person_id uuid PRIMARY KEY REFERENCES people(id),
  full_name varchar(150) NOT NULL,
  phone varchar(30) NOT NULL,
  work_email varchar(200) NOT NULL,
  registration_number varchar(40) NOT NULL DEFAULT '',
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sector_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(sector_id,organization_id) REFERENCES sectors(id,organization_id)
);
CREATE TABLE registration_requests (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people(id),
  full_name varchar(150) NOT NULL,
  phone varchar(30) NOT NULL,
  work_email varchar(200) NOT NULL,
  registration_number varchar(40) NOT NULL DEFAULT '',
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sector_id uuid NOT NULL,
  requested_kind varchar(20) NOT NULL CHECK(requested_kind IN ('participant','manager','grgd')),
  justification varchar(500) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES people(id),
  review_reason varchar(500),
  approved_kind varchar(20) CHECK(approved_kind IN ('participant','manager','grgd')),
  approved_scope varchar(20) CHECK(approved_scope IN ('participant','sector','organization','global')),
  participant_id uuid REFERENCES participants(id),
  membership_id uuid REFERENCES memberships(id),
  FOREIGN KEY(sector_id,organization_id) REFERENCES sectors(id,organization_id),
  CHECK((status='pending' AND reviewed_at IS NULL AND reviewed_by IS NULL)
     OR(status<>'pending' AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)),
  CHECK(status<>'approved' OR(participant_id IS NOT NULL AND approved_kind IS NOT NULL AND approved_scope IS NOT NULL)),
  CHECK(status<>'approved' OR((approved_kind='participant' AND membership_id IS NULL)
     OR(approved_kind IN ('manager','grgd') AND membership_id IS NOT NULL)))
);
CREATE UNIQUE INDEX registration_request_pending ON registration_requests(person_id) WHERE status='pending';
CREATE INDEX registration_request_created ON registration_requests(created_at DESC,id);
ALTER TABLE participants ADD COLUMN phone varchar(30) NOT NULL DEFAULT '';
ALTER TABLE participants ADD COLUMN registration_number varchar(40) NOT NULL DEFAULT '';
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE ON professional_profiles,registration_requests TO prgd_app;
  END IF;
END $$;
