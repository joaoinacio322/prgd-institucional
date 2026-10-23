-- Entradas institucionais anteriores não possuem prova dos dois fatores.
-- Contas fictícias locais continuam disponíveis; identidades reais exigirão novo login.
ALTER TABLE sessions ADD COLUMN auth_assurance varchar(20) NOT NULL DEFAULT 'legacy'
  CHECK(auth_assurance IN ('legacy','development','pwd_otp'));
ALTER TABLE login_flows ADD COLUMN target_identity_id uuid REFERENCES identities(id);
ALTER TABLE login_flows ADD COLUMN target_session_hash char(64) REFERENCES sessions(token_hash) ON DELETE CASCADE;
