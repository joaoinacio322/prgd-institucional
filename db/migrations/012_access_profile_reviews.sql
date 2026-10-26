CREATE TABLE access_change_requests (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES access_accounts(person_id),
  expected_version varchar(64) NOT NULL CHECK(expected_version ~ '^[a-f0-9]{64}$'),
  before_data jsonb NOT NULL,
  proposed_data jsonb NOT NULL,
  reason varchar(300) NOT NULL CHECK(length(trim(reason))>=3),
  requested_by uuid NOT NULL REFERENCES people(id),
  requested_membership_id uuid NOT NULL REFERENCES memberships(id),
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK(status IN('pending','approved','rejected','cancelled')),
  reviewed_by uuid REFERENCES people(id),
  review_reason varchar(300),
  applied_data jsonb,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK((status='pending' AND reviewed_by IS NULL AND review_reason IS NULL AND reviewed_at IS NULL) OR
    (status<>'pending' AND reviewed_by IS NOT NULL AND length(trim(review_reason))>=3 AND reviewed_at IS NOT NULL)),
  CHECK((status='approved')=(applied_data IS NOT NULL))
);
CREATE UNIQUE INDEX access_change_pending ON access_change_requests(person_id) WHERE status='pending';
CREATE INDEX access_change_created ON access_change_requests(created_at DESC,id DESC);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT ON access_change_requests TO prgd_app;
    GRANT UPDATE(status,reviewed_by,review_reason,reviewed_at,applied_data) ON access_change_requests TO prgd_app;
  END IF;
END $$;
