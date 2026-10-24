-- A entrada comum não precisa de vínculo de gestão. Não cria papéis privilegiados.
ALTER TABLE participants ADD COLUMN affiliation_verified boolean NOT NULL DEFAULT true;
-- Cadastros anteriores vieram da administração/gestores ou de revisão explícita.
-- Novos registros criados pela própria pessoa usam affiliation_verified=false.
ALTER TABLE registrations ALTER COLUMN membership_id DROP NOT NULL;
ALTER TABLE registrations ADD COLUMN source varchar(20) NOT NULL DEFAULT 'managed'
  CHECK(source IN ('managed','self'));
ALTER TABLE registrations ADD CONSTRAINT registrations_source_membership
  CHECK((source='managed' AND membership_id IS NOT NULL) OR(source='self' AND membership_id IS NULL));
ALTER TABLE memberships ADD COLUMN manager_designation varchar(20)
  CHECK(manager_designation IS NULL OR(role='manager' AND manager_designation IN('titular','substituto')));
