CREATE TABLE stakeholders (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (person_id, organization_id)
);

-- Gestores de órgão já aprovados são incluídos. Pessoas inscritas em eventos
-- não passam a ser monitoradas por terem cadastro ou login.
INSERT INTO stakeholders(id, person_id, organization_id)
SELECT DISTINCT ON (m.person_id, m.organization_id) m.id, m.person_id, m.organization_id
FROM memberships m JOIN organizations o ON o.id=m.organization_id JOIN people p ON p.id=m.person_id
WHERE m.role='manager' AND m.sector_id IS NULL AND m.status='active'
  AND m.approved_by IS NOT NULL AND m.valid_from<=now()
  AND (m.valid_until IS NULL OR m.valid_until>now()) AND p.active AND o.active
ORDER BY m.person_id, m.organization_id, m.valid_from DESC, m.id;

-- O histórico e as referências dos vínculos continuam disponíveis.
UPDATE memberships SET status='revoked' WHERE role='manager' AND sector_id IS NOT NULL
  AND status IN ('active','pending');
UPDATE sessions SET active_membership_id=NULL WHERE active_membership_id IN (
  SELECT id FROM memberships WHERE role='manager' AND sector_id IS NOT NULL
);
