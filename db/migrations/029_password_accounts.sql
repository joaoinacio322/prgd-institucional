ALTER TABLE sessions DROP CONSTRAINT sessions_auth_assurance_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_auth_assurance_check
  CHECK (auth_assurance IN ('legacy','development','pwd_otp','google','local_password'));

CREATE TABLE password_accounts (
  person_id uuid PRIMARY KEY REFERENCES access_accounts(person_id),
  identity_id uuid NOT NULL UNIQUE REFERENCES identities(id),
  email varchar(254) NOT NULL UNIQUE CHECK (email=lower(email)),
  credential_hash text NOT NULL,
  invitation_expires_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5),
  locked_until timestamptz,
  phone varchar(20),
  registration_number varchar(80),
  affiliation varchar(180)
);
