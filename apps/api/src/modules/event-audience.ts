import type { Pool, PoolClient } from 'pg';
// Fragmentos internos: aliases e parâmetros vêm do código, nunca da requisição.
export const eventProfiles = ['admin', 'grgd', 'nsi_manager', 'sector_manager'] as const;
export function managerAudience(org: string, sector: string, role = "'manager'") {
  return `(e.status<>'draft' AND ((e.audience='all' AND NOT e.organization_quota_enabled) OR (
    EXISTS(SELECT 1 FROM event_organizations a WHERE a.event_id=e.id AND a.organization_id=${org})
    AND (e.organization_quota_enabled OR NOT EXISTS(SELECT 1 FROM event_profiles ep WHERE ep.event_id=e.id)
      OR EXISTS(SELECT 1 FROM event_profiles ep WHERE ep.event_id=e.id AND ep.profile=
        CASE WHEN ${role}='manager' THEN CASE WHEN ${sector}::uuid IS NULL THEN 'nsi_manager' ELSE 'sector_manager' END ELSE ${role} END))
    AND (NOT e.organization_quota_enabled OR ${sector}::uuid IS NULL OR
      EXISTS(SELECT 1 FROM event_organization_releases rel
        WHERE rel.event_id=e.id AND rel.organization_id=${org}
        AND (rel.mode='shared' OR (rel.mode='sector' AND EXISTS(
          SELECT 1 FROM event_sector_reservations v
          WHERE v.event_id=e.id AND v.organization_id=${org}
            AND v.sector_id=${sector} AND v.capacity>0)))))
    AND (NOT EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=e.id)
      OR EXISTS(SELECT 1 FROM event_sectors es JOIN sectors s ON s.id=es.sector_id
        WHERE es.event_id=e.id AND es.organization_id=${org} AND s.active
        AND (${sector}::uuid IS NULL OR es.sector_id=${sector}))))))`;
}
function validMembership(person: string) {
  return `FROM memberships pm JOIN organizations po ON po.id=pm.organization_id
    LEFT JOIN sectors ps ON ps.id=pm.sector_id JOIN access_accounts pa ON pa.person_id=pm.person_id
    JOIN people pp ON pp.id=pm.person_id WHERE pm.person_id=${person} AND pp.active AND pa.status='active'
    AND pm.status='active' AND pm.approved_by IS NOT NULL AND pm.valid_from<=now()
    AND(pm.valid_until IS NULL OR pm.valid_until>now()) AND po.active AND(ps.id IS NULL OR ps.active)
    AND EXISTS(SELECT 1 FROM identities pi WHERE pi.person_id=pm.person_id AND pi.active)`;
}
export const participantAudience = `(e.audience='all' OR (
  (t.affiliation_verified OR EXISTS(SELECT 1 ${validMembership('t.person_id')}
    AND pm.organization_id=t.organization_id AND(pm.sector_id IS NULL OR pm.sector_id=t.sector_id)))
  AND EXISTS(SELECT 1 FROM event_organizations a WHERE a.event_id=e.id AND a.organization_id=t.organization_id)
  AND (NOT EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=e.id)
    OR EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=e.id AND es.sector_id=t.sector_id))
  AND (NOT EXISTS(SELECT 1 FROM event_job_titles ej WHERE ej.event_id=e.id)
    OR EXISTS(SELECT 1 FROM event_job_titles ej WHERE ej.event_id=e.id AND lower(ej.job_title)=lower(trim(t.job_title))))
  AND (NOT EXISTS(SELECT 1 FROM event_profiles ep WHERE ep.event_id=e.id)
    OR EXISTS(SELECT 1 ${validMembership('t.person_id')}
      AND(pm.role IN('admin','grgd') OR(pm.organization_id=t.organization_id AND(pm.sector_id IS NULL OR pm.sector_id=t.sector_id)))
      AND EXISTS(SELECT 1 FROM event_profiles ep WHERE ep.event_id=e.id AND ep.profile=
        CASE WHEN pm.role='manager' THEN CASE WHEN pm.sector_id IS NULL THEN 'nsi_manager' ELSE 'sector_manager' END ELSE pm.role END)))))`;
/** Mantém as permissões usadas na elegibilidade válidas até confirmar a inscrição. */
export async function lockParticipantAccess(client: PoolClient, personId: string) {
  await client.query(
    `SELECT pm.id ${validMembership('$1')} ORDER BY pm.id FOR SHARE OF pm,po,pa,pp`,
    [personId],
  );
}
export async function candidateEligible(
  client: Pool | PoolClient,
  eventId: string,
  t: {
    person_id: string;
    organization_id: string;
    sector_id: string;
    job_title: string;
    affiliation_verified: boolean;
  },
) {
  return Boolean(
    (
      await client.query(
        `SELECT e.id FROM events e JOIN
    (SELECT $2::uuid AS person_id,$3::uuid AS organization_id,$4::uuid AS sector_id,$5::text AS job_title,$6::boolean AS affiliation_verified) t ON true
    WHERE e.id=$1 AND ${participantAudience}`,
        [eventId, t.person_id, t.organization_id, t.sector_id, t.job_title, t.affiliation_verified],
      )
    ).rows[0],
  );
}

/** Liberação já concluída pelo gestor para o vínculo e o setor informados. */
export function releasedAudience(org: string, sector: string) {
  return `EXISTS(SELECT 1 FROM event_organization_releases rel
    WHERE rel.event_id=e.id AND rel.organization_id=${org}
    AND (rel.mode='shared' OR (rel.mode='sector' AND EXISTS(
      SELECT 1 FROM event_sector_reservations v
      WHERE v.event_id=e.id AND v.organization_id=${org}
      AND v.sector_id=${sector} AND v.capacity>0))))`;
}
