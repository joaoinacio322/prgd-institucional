-- Perfil confirmado pelo Google. E-mail não é chave de identidade nem concede acesso.
ALTER TABLE sessions DROP CONSTRAINT sessions_auth_assurance_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_auth_assurance_check
  CHECK(auth_assurance IN ('legacy','development','pwd_otp','google'));
CREATE TABLE google_profiles (
  identity_id uuid PRIMARY KEY REFERENCES identities(id),
  verified_email varchar(254) NOT NULL,
  last_login_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX google_profiles_email ON google_profiles(lower(verified_email));
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE ON google_profiles TO prgd_app;
  END IF;
END $$;
