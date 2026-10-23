-- Conta de acesso é independente da pessoa participante e dos vínculos.
CREATE TABLE access_accounts (
  person_id uuid PRIMARY KEY REFERENCES people(id),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  status_changed_by uuid REFERENCES people(id),
  change_reason varchar(300) NOT NULL DEFAULT '',
  login_not_before timestamptz,
  CHECK(status<>'blocked' OR status_changed_by IS NOT NULL)
);
INSERT INTO access_accounts(person_id) SELECT DISTINCT person_id FROM identities;
CREATE INDEX identities_person ON identities(person_id);
ALTER TABLE login_flows ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

-- Atualização de instalação existente. Em banco novo, db/roles.sql é aplicado
-- após criar o papel; não presumir que ele já exista na máquina do desenvolvedor.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE ON access_accounts TO prgd_app;
    GRANT INSERT ON identities TO prgd_app;
  END IF;
END $$;
