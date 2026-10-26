-- Configurações antigas continuam válidas até a equipe gerar o código rotativo.
ALTER TABLE event_attendance_settings
  ALTER COLUMN code_hash DROP NOT NULL,
  ALTER COLUMN code_salt DROP NOT NULL,
  ADD COLUMN code_mode varchar(12) NOT NULL DEFAULT 'static' CHECK(code_mode IN('static','rotating')),
  ADD COLUMN rotation_secret char(64),
  ADD COLUMN rotation_started_at timestamptz,
  ADD CONSTRAINT attendance_code_mode_integrity CHECK(
    (code_mode='static' AND code_hash IS NOT NULL AND code_salt IS NOT NULL
      AND rotation_secret IS NULL AND rotation_started_at IS NULL)
    OR (code_mode='rotating' AND code_hash IS NULL AND code_salt IS NULL
      AND rotation_secret IS NOT NULL AND rotation_secret ~ '^[0-9a-f]{64}$' AND rotation_started_at IS NOT NULL)
  );
-- A auditoria continua registrando somente versão e período; a chave não é exposta pela API.
