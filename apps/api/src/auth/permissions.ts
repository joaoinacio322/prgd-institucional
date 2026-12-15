import type { Pool, PoolClient } from 'pg';
import type { AccessContext } from './access.js';
import { ensure } from '../shared/errors.js';

export type ModulePermission = {
  view: boolean;
  edit: boolean;
  approve: boolean;
  export: boolean;
};

export type EffectivePermissions = {
  profileSlug: string;
  profileName: string;
  scope: 'global' | 'organization' | 'sector' | 'public';
  homeView: 'admin' | 'agency_manager' | 'sector_manager' | 'operator' | 'participant';
  eventos: ModulePermission;
  checkin: ModulePermission;
  orgaos: ModulePermission;
  doe: ModulePermission;
  acessos: ModulePermission;
};

type PermTuple = [boolean, boolean, boolean, boolean];
type MatrixPayload = {
  eventos: PermTuple;
  checkin: PermTuple;
  orgaos: PermTuple;
  doe: PermTuple;
  acessos: PermTuple;
};

function fromTuple(t?: PermTuple | null): ModulePermission {
  if (!Array.isArray(t) || t.length < 4) {
    return { view: false, edit: false, approve: false, export: false };
  }
  return {
    view: Boolean(t[0]),
    edit: Boolean(t[1]),
    approve: Boolean(t[2]),
    export: Boolean(t[3]),
  };
}

function applyOverride(perm: ModulePermission, flag?: boolean): ModulePermission {
  if (flag === false) {
    return { view: false, edit: false, approve: false, export: false };
  }
  if (flag === true && !perm.view) {
    return { ...perm, view: true };
  }
  return perm;
}

function fallbackForRole(role?: string | null, hasSector = false): EffectivePermissions {
  if (role === 'admin') {
    const full = { view: true, edit: true, approve: true, export: true };
    return {
      profileSlug: 'administrador-prgd',
      profileName: 'Administrador PRGD',
      scope: 'global',
      homeView: 'admin',
      eventos: { ...full },
      checkin: { ...full },
      orgaos: { ...full },
      doe: { ...full },
      acessos: { ...full },
    };
  }
  if (role === 'grgd') {
    return {
      profileSlug: 'equipe-grgd',
      profileName: 'Equipe GRGD',
      scope: 'global',
      homeView: 'admin',
      eventos: { view: true, edit: true, approve: true, export: true },
      checkin: { view: true, edit: true, approve: true, export: true },
      orgaos: { view: true, edit: true, approve: false, export: true },
      doe: { view: false, edit: false, approve: false, export: false },
      acessos: { view: true, edit: false, approve: false, export: false },
    };
  }
  if (role === 'manager') {
    return {
      profileSlug: hasSector ? 'gestor-de-setor' : 'ponto-focal-tic',
      profileName: hasSector ? 'Gestor de Setor' : 'Gestor de Órgão (Ponto Focal TIC)',
      scope: 'organization',
      homeView: hasSector ? 'sector_manager' : 'agency_manager',
      eventos: { view: true, edit: false, approve: false, export: false },
      checkin: { view: false, edit: false, approve: false, export: false },
      orgaos: { view: true, edit: true, approve: false, export: false },
      doe: { view: false, edit: false, approve: false, export: false },
      acessos: { view: false, edit: false, approve: false, export: false },
    };
  }
  return {
    profileSlug: 'acesso-inicial-ldap',
    profileName: 'Somente Eventos',
    scope: 'public',
    homeView: 'participant',
    eventos: { view: true, edit: false, approve: false, export: false },
    checkin: { view: false, edit: false, approve: false, export: false },
    orgaos: { view: false, edit: false, approve: false, export: false },
    doe: { view: false, edit: false, approve: false, export: false },
    acessos: { view: false, edit: false, approve: false, export: false },
  };
}

export async function effectivePermissionsFor(
  db: Pool | PoolClient,
  personId: string,
  role?: string | null,
): Promise<EffectivePermissions> {
  const row = (
    await db.query(
      `SELECT a.custom_profile_id, a.module_overrides,
              arp.slug AS profile_slug, arp.name AS profile_name, arp.scope_label, arp.permissions AS matrix,
              EXISTS(
                SELECT 1 FROM memberships m
                WHERE m.person_id = $1 AND m.status = 'active' AND m.sector_id IS NOT NULL
              ) AS has_sector_membership
       FROM access_accounts a
       LEFT JOIN access_role_profiles arp ON arp.id = a.custom_profile_id
       WHERE a.person_id = $1`,
      [personId],
    )
  ).rows[0] as
    | {
        custom_profile_id: string | null;
        module_overrides: Record<string, boolean | string> | null;
        profile_slug: string | null;
        profile_name: string | null;
        scope_label: string | null;
        matrix: MatrixPayload | null;
        has_sector_membership: boolean;
      }
    | undefined;

  const base =
    row?.custom_profile_id && row.matrix
      ? (() => {
          const slug = row.profile_slug || 'personalizado';
          const scope =
            row.scope_label === 'Global (Todos os órgãos)'
              ? ('global' as const)
              : row.scope_label === 'Somente setor do usuário'
                ? ('sector' as const)
              : row.scope_label === 'Somente órgão do usuário'
                ? ('organization' as const)
                : ('public' as const);
          return {
            profileSlug: slug,
            profileName: row.profile_name || 'Perfil personalizado',
            scope,
            homeView: 'participant' as const,
            eventos: fromTuple(row.matrix.eventos),
            checkin: fromTuple(row.matrix.checkin),
            orgaos: fromTuple(row.matrix.orgaos),
            doe: fromTuple(row.matrix.doe),
            acessos: fromTuple(row.matrix.acessos),
          };
        })()
      : fallbackForRole(role, Boolean(row?.has_sector_membership));

  const ov = row?.module_overrides;
  const effective = !ov || typeof ov !== 'object' ? base : {
    ...base,
    scope: ov.scope === 'global' || ov.scope === 'organization' || ov.scope === 'sector' ? ov.scope : base.scope,
    eventos: applyOverride(base.eventos, typeof ov.eventos === 'boolean' ? ov.eventos : undefined),
    checkin: applyOverride(base.checkin, typeof ov.checkin === 'boolean' ? ov.checkin : undefined),
    orgaos: applyOverride(base.orgaos, typeof ov.orgaos === 'boolean' ? ov.orgaos : undefined),
    doe: applyOverride(base.doe, typeof ov.doe === 'boolean' ? ov.doe : undefined),
    acessos: applyOverride(base.acessos, typeof ov.acessos === 'boolean' ? ov.acessos : undefined),
  };
  if (!row?.custom_profile_id) return effective;
  if (effective.checkin.view && (row.profile_slug === 'credenciamento' || !effective.eventos.view) && !effective.orgaos.view &&
      !effective.doe.view && !effective.acessos.view) {
    return { ...effective, homeView: 'operator' };
  }
  if (effective.scope === 'public' ||
      (!effective.orgaos.view && !effective.doe.view && !effective.acessos.view &&
       !effective.eventos.edit && !effective.eventos.approve && !effective.eventos.export)) {
    return { ...effective, homeView: 'participant' };
  }
  if (effective.scope === 'sector') return { ...effective, homeView: 'sector_manager' };
  if (effective.scope === 'organization') {
    return { ...effective, homeView: row.profile_slug === 'gestor-de-setor' ? 'sector_manager' : 'agency_manager' };
  }
  return { ...effective, homeView: 'admin' };
}

export async function requireModulePermission(
  db: Pool | PoolClient,
  ctx: AccessContext,
  module: 'eventos' | 'checkin' | 'orgaos' | 'doe' | 'acessos',
  action: keyof ModulePermission,
) {
  const permissions = await effectivePermissionsFor(db, ctx.personId, ctx.role);
  ensure(permissions[module][action], 403, 'Esta ação não foi delegada para a sua conta.');
  return permissions;
}
