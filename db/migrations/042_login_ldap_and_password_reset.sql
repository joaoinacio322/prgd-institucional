-- Suporte à autenticação LDAP da ATI e tokens de recuperação de senha seguros, temporários e de uso único.

ALTER TABLE sessions DROP CONSTRAINT sessions_auth_assurance_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_auth_assurance_check
  CHECK (auth_assurance IN ('legacy','development','pwd_otp','google','local_password','ldap'));

CREATE TABLE password_reset_tokens (
  token_hash char(64) PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES password_accounts(person_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX password_reset_tokens_person_idx
  ON password_reset_tokens(person_id, created_at DESC);
