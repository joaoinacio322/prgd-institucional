-- Retira somente os três cadastros conhecidos do seed fictício.
-- Histórico com referências é preservado; não exclui pessoas ou inscrições.
UPDATE memberships SET organization_id=(SELECT id FROM organizations WHERE active AND (upper(code)='ATI' OR lower(trim(name)) IN('agência estadual de tecnologia da informação','ati – agência estadual de tecnologia da informação')) ORDER BY code LIMIT 1)
WHERE organization_id='10000000-0000-4000-8000-000000000001'
AND role IN('admin','grgd') AND sector_id IS NULL
AND EXISTS(SELECT 1 FROM organizations WHERE id=organization_id AND code='ATI-DEMO')
AND EXISTS(SELECT 1 FROM organizations WHERE active AND (upper(code)='ATI' OR lower(trim(name)) IN('agência estadual de tecnologia da informação','ati – agência estadual de tecnologia da informação')));

-- Se a ATI preexistente estiver inativa, não bloquear o acesso global vigente.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM memberships m JOIN organizations o ON o.id=m.organization_id WHERE o.code='ATI-DEMO' AND m.role IN('admin','grgd')) THEN
    RAISE EXCEPTION 'Ative o cadastro real da ATI antes de retirar o órgão de demonstração.';
  END IF;
END $$;

UPDATE organizations SET active=false WHERE
  (id='10000000-0000-4000-8000-000000000001' AND code='ATI-DEMO') OR
  (id='10000000-0000-4000-8000-000000000002' AND code='AURORA') OR
  (id='10000000-0000-4000-8000-000000000003' AND code='HORIZONTE');

-- Remove fisicamente os cadastros que não tenham qualquer referência.
DELETE FROM organizations o WHERE NOT o.active AND (
  (id='10000000-0000-4000-8000-000000000001' AND code='ATI-DEMO') OR
  (id='10000000-0000-4000-8000-000000000002' AND code='AURORA') OR
  (id='10000000-0000-4000-8000-000000000003' AND code='HORIZONTE'))
AND NOT EXISTS(SELECT 1 FROM sectors WHERE organization_id=o.id)
AND NOT EXISTS(SELECT 1 FROM memberships WHERE organization_id=o.id)
AND NOT EXISTS(SELECT 1 FROM participants WHERE organization_id=o.id)
AND NOT EXISTS(SELECT 1 FROM event_organizations WHERE organization_id=o.id)
AND NOT EXISTS(SELECT 1 FROM registrations WHERE organization_id=o.id)
AND NOT EXISTS(SELECT 1 FROM professional_profiles WHERE organization_id=o.id)
AND NOT EXISTS(SELECT 1 FROM registration_requests WHERE organization_id=o.id)
AND NOT EXISTS(SELECT 1 FROM audit_events WHERE organization_id=o.id);
