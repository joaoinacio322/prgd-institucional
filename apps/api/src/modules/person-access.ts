/** Acesso efetivo por pessoa. Associação é sempre pelo ID, nunca pelo e-mail. */
export const accessProfiles = ['common', 'sector_manager', 'nsi_manager', 'grgd', 'admin'] as const;
export const personAccessCtes = `access_state AS (
  SELECT p.id AS person_id,
    CASE WHEN a.person_id IS NULL THEN 'no_account' WHEN a.status='blocked' THEN 'blocked'
      WHEN NOT p.active OR NOT EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active)
      THEN 'unavailable' ELSE 'enabled' END AS access_status,
    ARRAY(SELECT DISTINCT CASE WHEN m.role='manager' THEN
      CASE WHEN m.sector_id IS NULL THEN 'nsi_manager' ELSE 'sector_manager' END ELSE m.role END
      FROM memberships m JOIN organizations o ON o.id=m.organization_id
      LEFT JOIN sectors s ON s.id=m.sector_id WHERE m.person_id=p.id AND m.status='active'
      AND m.approved_by IS NOT NULL AND m.valid_from<=now() AND(m.valid_until IS NULL OR m.valid_until>now())
      AND o.active AND(s.id IS NULL OR s.active) ORDER BY 1) AS management_profiles
  FROM people p LEFT JOIN access_accounts a ON a.person_id=p.id
), person_access AS (
  SELECT person_id,access_status,CASE WHEN access_status<>'enabled' THEN ARRAY[]::text[]
    WHEN cardinality(management_profiles)=0 THEN ARRAY['common']::text[] ELSE management_profiles END AS access_profiles
  FROM access_state
)`;
