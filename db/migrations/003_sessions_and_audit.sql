-- Identificador público independente do segredo/hash da sessão.
ALTER TABLE sessions ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX sessions_public_id ON sessions(id);
CREATE INDEX sessions_person_expiry ON sessions(person_id,expires_at);
CREATE INDEX audit_events_action_created ON audit_events(action,created_at DESC,id DESC);
CREATE INDEX audit_events_actor_created ON audit_events(actor_id,created_at DESC,id DESC);
