-- Endereço verificado pelo provedor OIDC institucional. A identidade continua sendo emissor + subject.
ALTER TABLE identities ADD COLUMN institutional_email varchar(254)
  CHECK (institutional_email IS NULL OR institutional_email=lower(institutional_email));
CREATE INDEX identities_institutional_email ON identities(institutional_email)
  WHERE institutional_email IS NOT NULL;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT UPDATE(institutional_email) ON identities TO prgd_app;
  END IF;
END $$;
