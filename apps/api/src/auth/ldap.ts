import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from 'ldapts';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Config } from '../config.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { AppError, ensure } from '../shared/errors.js';
import { institutionalSubject, lockInstitutionalIdentity } from './institutional-account.js';
import { lockLoginEmail, loginEmail, matchingPasswordPerson } from './login-email.js';

export const LDAP_ISSUER = 'urn:prgd:ldap';

export type LdapDirectoryProfile = {
  uid: string;
  email?: string;
  name?: string;
  org?: string;
  jobTitle?: string;
  dn?: string;
};

export type LdapAuthenticator = (
  username: string,
  password: string,
) => Promise<LdapDirectoryProfile | null>;

/** Escapa caracteres especiais segundo RFC 4515 para impedir injeção em filtros LDAP. */
export function escapeLdapFilterValue(value: string): string {
  return value
    .replaceAll('\\', '\\5c')
    .replaceAll('*', '\\2a')
    .replaceAll('(', '\\28')
    .replaceAll(')', '\\29')
    .replaceAll('\0', '\\00');
}

function firstStringAttribute(
  entry: Record<string, unknown>,
  attr: string,
): string | undefined {
  const raw = entry[attr];
  if (typeof raw === 'string') return raw.trim() || undefined;
  if (Array.isArray(raw)) {
    const first = raw.find((item) => typeof item === 'string' && item.trim().length > 0);
    return typeof first === 'string' ? first.trim() : undefined;
  }
  if (Buffer.isBuffer(raw)) return raw.toString('hex');
  return undefined;
}

const GENERIC_LDAP_OU = new Set([
  'users',
  'user',
  'usuarios',
  'usuários',
  'people',
  'pessoas',
  'contas',
  'accounts',
]);

/** Resolve a sigla/identificador de órgão a partir de atributo LDAP, DN ou domínio de e-mail estadual. */
export function resolveLdapOrg(
  entry: Record<string, unknown>,
  attrOrg = 'o',
  dn?: string,
  email?: string,
): string | undefined {
  const direct = firstStringAttribute(entry, attrOrg);
  if (direct && !GENERIC_LDAP_OU.has(direct.toLowerCase())) {
    return direct.length <= 16 ? direct.toUpperCase() : direct;
  }
  if (dn) {
    const dcMatch = /(?:dc|ou)=([^,]+),\s*dc=pe,\s*dc=gov,\s*dc=br\b/i.exec(dn);
    const seg = dcMatch?.[1]?.trim();
    if (seg && !GENERIC_LDAP_OU.has(seg.toLowerCase())) {
      return seg.toUpperCase();
    }
  }
  const ou = firstStringAttribute(entry, 'ou');
  if (ou && !GENERIC_LDAP_OU.has(ou.toLowerCase())) {
    return ou.length <= 16 ? ou.toUpperCase() : ou;
  }
  if (email) {
    const mailMatch = /@([a-z0-9-]+)\.pe\.gov\.br$/i.exec(email.trim());
    const sub = mailMatch?.[1]?.trim();
    if (sub && sub.toLowerCase() !== 'expresso') {
      return sub.toUpperCase();
    }
  }
  return undefined;
}

export function createLdapAuthenticator(config: Config): LdapAuthenticator {
  const ca = config.LDAP_TLS_CA ? [readFileSync(config.LDAP_TLS_CA, 'utf8')] : undefined;
  const tlsOptions = { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
  const isLdaps = Boolean(config.LDAP_URL?.startsWith('ldaps://'));

  return async (username, password) => {
    if (!config.LDAP_ENABLED || !config.LDAP_URL || !config.LDAP_BASE_DN) {
      throw new AppError(
        503,
        'A autenticação LDAP da ATI ainda não foi configurada. Utilize a Conta Padrão ou procure a administração.',
        'LDAP_NOT_CONFIGURED',
      );
    }
    const cleanUser = username.trim();
    if (!cleanUser || !password) return null;

    const searchClient = new Client({
      url: config.LDAP_URL,
      timeout: config.LDAP_TIMEOUT_MS,
      connectTimeout: config.LDAP_TIMEOUT_MS,
      ...(isLdaps ? { tlsOptions } : {}),
    });

    let matchedDn: string | undefined;
    let uid: string | undefined;
    let email: string | undefined;
    let name: string | undefined;
    let org: string | undefined;
    let jobTitle: string | undefined;

    try {
      if (!isLdaps && config.LDAP_STARTTLS) {
        await searchClient.startTLS(tlsOptions);
      }
      if (config.LDAP_BIND_DN && config.LDAP_BIND_PASSWORD) {
        await searchClient.bind(config.LDAP_BIND_DN, config.LDAP_BIND_PASSWORD);
      } else {
        await searchClient.bind(cleanUser, password);
      }

      const filter = config.LDAP_USER_FILTER.replaceAll(
        '{{username}}',
        escapeLdapFilterValue(cleanUser),
      );
      const { searchEntries } = await searchClient.search(config.LDAP_BASE_DN, {
        scope: 'sub',
        filter,
        attributes: [
          config.LDAP_ATTR_UID,
          config.LDAP_ATTR_EMAIL,
          config.LDAP_ATTR_NAME,
          config.LDAP_ATTR_ORG,
          'ou',
          config.LDAP_ATTR_JOB_TITLE,
        ],
        sizeLimit: 2,
      });

      if (searchEntries.length !== 1) return null;
      const entry = searchEntries[0] as Record<string, unknown> & { dn: string };
      matchedDn = entry.dn;
      uid =
        firstStringAttribute(entry, config.LDAP_ATTR_UID) ??
        firstStringAttribute(entry, 'entryUUID') ??
        firstStringAttribute(entry, 'uid') ??
        entry.dn;
      email = firstStringAttribute(entry, config.LDAP_ATTR_EMAIL);
      name = firstStringAttribute(entry, config.LDAP_ATTR_NAME);
      org = resolveLdapOrg(entry, config.LDAP_ATTR_ORG, matchedDn, email);
      jobTitle = firstStringAttribute(entry, config.LDAP_ATTR_JOB_TITLE);
    } catch (error) {
      const code = (error as { code?: number | string }).code;
      // 49 = invalidCredentials no protocolo LDAP
      if (code === 49) return null;
      throw new AppError(
        503,
        'O diretório LDAP da ATI está indisponível no momento. Tente novamente em instantes ou use a Conta Padrão.',
        'LDAP_UNAVAILABLE',
      );
    } finally {
      await searchClient.unbind().catch(() => undefined);
    }

    if (!matchedDn || !uid) return null;

    // Quando a busca foi feita com conta de serviço, valida a senha diretamente com bind do usuário.
    if (config.LDAP_BIND_DN) {
      const userClient = new Client({
        url: config.LDAP_URL,
        timeout: config.LDAP_TIMEOUT_MS,
        connectTimeout: config.LDAP_TIMEOUT_MS,
        ...(isLdaps ? { tlsOptions } : {}),
      });
      try {
        if (!isLdaps && config.LDAP_STARTTLS) {
          await userClient.startTLS(tlsOptions);
        }
        await userClient.bind(matchedDn, password);
      } catch (error) {
        const code = (error as { code?: number | string }).code;
        if (code === 49 || code === 53 || code === 32) return null;
        throw new AppError(
          503,
          'Não foi possível validar as credenciais no diretório LDAP da ATI.',
          'LDAP_UNAVAILABLE',
        );
      } finally {
        await userClient.unbind().catch(() => undefined);
      }
    }

    return { uid, email, name, org, jobTitle, dn: matchedDn };
  };
}

/**
 * Vincula ou registra localmente o perfil já autenticado pelo diretório LDAP da ATI.
 * Nunca armazena senhas LDAP e nunca concede vínculos privilegiados automaticamente.
 */
export async function ldapAccount(
  db: Pool,
  rawProfile: LdapDirectoryProfile,
  mayRegister: boolean,
) {
  const profile = z
    .object({
      uid: institutionalSubject,
      email: loginEmail.optional().catch(undefined),
      name: z.string().trim().min(1).max(150).optional().catch(undefined),
      org: z.string().trim().min(1).max(80).optional().catch(undefined),
      jobTitle: z.string().trim().min(1).max(120).optional().catch(undefined),
    })
    .parse(rawProfile);

  return transaction(db, async (client) => {
    await lockInstitutionalIdentity(client, LDAP_ISSUER, profile.uid);
    if (profile.email) await lockLoginEmail(client, profile.email);

    const existing = (
      await client.query(
        `SELECT i.id,i.person_id,i.active,i.institutional_email,i.ldap_org_code,i.ldap_job_title,
                p.active AS person_active,a.status
         FROM identities i JOIN people p ON p.id=i.person_id
         LEFT JOIN access_accounts a ON a.person_id=p.id
         WHERE i.issuer=$1 AND i.subject=$2`,
        [LDAP_ISSUER, profile.uid],
      )
    ).rows[0];

    if (existing) {
      ensure(
        existing.active && existing.person_active && existing.status === 'active',
        403,
        'Conta bloqueada ou inativa.',
        'ACCOUNT_BLOCKED',
      );
      const nextEmail = profile.email ?? existing.institutional_email;
      const nextOrg = profile.org ?? existing.ldap_org_code ?? '';
      const nextJob = profile.jobTitle ?? existing.ldap_job_title ?? '';
      if (
        nextEmail !== existing.institutional_email ||
        nextOrg !== (existing.ldap_org_code ?? '') ||
        nextJob !== (existing.ldap_job_title ?? '')
      ) {
        await client.query(
          'UPDATE identities SET institutional_email=$2, ldap_org_code=$3, ldap_job_title=$4 WHERE id=$1',
          [existing.id, nextEmail, nextOrg, nextJob],
        );
      }
      return { id: existing.id as string, person_id: existing.person_id as string };
    }

    ensure(
      mayRegister,
      403,
      'Sua identidade LDAP ainda não foi vinculada ao PRGD.',
      'IDENTITY_NOT_LINKED',
    );

    const linkedPerson = profile.email
      ? await matchingPasswordPerson(client, profile.email, true)
      : undefined;
    const personId = linkedPerson ?? randomUUID();
    const identityId = randomUUID();

    if (!linkedPerson) {
      await client.query('INSERT INTO people(id,full_name) VALUES($1,$2)', [
        personId,
        profile.name ?? profile.email ?? profile.uid,
      ]);
      await client.query('INSERT INTO access_accounts(person_id) VALUES($1)', [personId]);
    }

    await client.query(
      'INSERT INTO identities(id,person_id,issuer,subject,institutional_email,ldap_org_code,ldap_job_title) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        identityId,
        personId,
        LDAP_ISSUER,
        profile.uid,
        profile.email ?? null,
        profile.org ?? '',
        profile.jobTitle ?? '',
      ],
    );

    await audit(
      client,
      { personId, membershipId: null, organizationId: null },
      linkedPerson ? 'account.ldap_linked' : 'account.ldap_registered',
      'account',
      personId,
      { identityId },
    );

    return { id: identityId, person_id: personId };
  });
}
