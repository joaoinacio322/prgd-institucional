// Fragmentos internos: aliases e parâmetros vêm do código, nunca da requisição.
export function managerAudience(org: string, sector: string) {
  return `(e.status<>'draft' AND (e.audience='all' OR (
    EXISTS(SELECT 1 FROM event_organizations a WHERE a.event_id=e.id AND a.organization_id=${org})
    AND (NOT EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=e.id)
      OR EXISTS(SELECT 1 FROM event_sectors es JOIN sectors s ON s.id=es.sector_id
        WHERE es.event_id=e.id AND es.organization_id=${org} AND s.active
        AND (${sector}::uuid IS NULL OR es.sector_id=${sector}))))))`;
}
export const participantAudience = `(e.audience='all' OR (t.affiliation_verified
  AND EXISTS(SELECT 1 FROM event_organizations a WHERE a.event_id=e.id AND a.organization_id=t.organization_id)
  AND (NOT EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=e.id)
    OR EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=e.id AND es.sector_id=t.sector_id))
  AND (NOT EXISTS(SELECT 1 FROM event_job_titles ej WHERE ej.event_id=e.id)
    OR EXISTS(SELECT 1 FROM event_job_titles ej WHERE ej.event_id=e.id AND lower(ej.job_title)=lower(trim(t.job_title))))))`;
