-- 045: Perfis exclusivos de credenciamento (operadores de recepção por evento)
CREATE TABLE IF NOT EXISTS event_credentialing_operators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  station TEXT NOT NULL,
  operator_name TEXT NOT NULL,
  email TEXT NOT NULL,
  access_code_hash TEXT NOT NULL,
  display_code TEXT NOT NULL,
  notify_email BOOLEAN NOT NULL DEFAULT true,
  email_status TEXT NOT NULL DEFAULT 'pending',
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES people(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_event_cred_operators_event_active
  ON event_credentialing_operators(event_id, active, created_at DESC);
