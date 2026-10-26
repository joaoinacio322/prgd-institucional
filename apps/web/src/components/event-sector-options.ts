import type { Organization, Sector } from '../types';
export function sectorOptions(
  organizations: Organization[],
  sectors: Sector[],
  selectedOrganizations: string[],
) {
  const groups = new Map<string, Sector[]>();
  for (const sector of sectors) {
    const key = sector.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
    groups.set(key, [...(groups.get(key) || []), sector]);
  }
  return [...groups.entries()]
    .flatMap(([key, records]) => {
      const visible = records.filter((s) => selectedOrganizations.includes(s.organization_id));
      if (!visible.length) return [];
      const common =
        organizations.length > 0 &&
        organizations.every((o) => records.some((s) => s.organization_id === o.id));
      return common
        ? [
            {
              key: 'common:' + key,
              name: records[0].name,
              ids: visible.map((s) => s.id),
              common: true,
            },
          ]
        : visible.map((s) => ({
            key: s.id,
            name: s.name + ' · ' + s.organization_name,
            ids: [s.id],
            common: false,
          }));
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
