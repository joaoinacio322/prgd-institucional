import { createHash, createHmac, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import type { Config } from '../config.js';

const derive = promisify(scrypt);

export const VALIDATOR_OP_COOKIE = 'prgd_validator_op';
export const VALIDATOR_OP_TTL_SECONDS = 12 * 60 * 60;

export type ValidatorOperatorSession = {
  opId: string;
  eventId: string;
  station: string;
  operatorName: string;
  email: string;
  createdBy: string;
  csrfToken: string;
};

type CookiePayload = {
  opId: string;
  eventId: string;
  csrf: string;
  exp: number;
};

export function validatorSecretSeed(config?: Config): string {
  return config?.PASSWORD_PEPPER || config?.DATABASE_URL || 'prgd-validator-local-seed';
}

function hmacFor(payloadB64: string, accessCodeHash: string, secretSeed: string): Buffer {
  const key = createHash('sha256')
    .update(`prgd-val-op:${secretSeed}:${accessCodeHash}`)
    .digest();
  return createHmac('sha256', key).update(payloadB64).digest();
}

export async function verifyOperatorAccessCode(code: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const derived = (await derive(code, salt, expected.length)) as Buffer;
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signValidatorOperatorCookie(
  op: { id: string; event_id: string; access_code_hash: string },
  csrf: string,
  secretSeed: string,
  ttlSeconds = VALIDATOR_OP_TTL_SECONDS,
): string {
  const payload: CookiePayload = {
    opId: op.id,
    eventId: op.event_id,
    csrf,
    exp: Date.now() + ttlSeconds * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = hmacFor(payloadB64, op.access_code_hash, secretSeed).toString('base64url');
  return `${payloadB64}.${sigB64}`;
}

export async function readValidatorOperator(
  db: Pool | PoolClient,
  cookieValue: string | undefined,
  expectedEventId: string | undefined,
  secretSeed: string,
): Promise<ValidatorOperatorSession | null> {
  if (!cookieValue) return null;
  const dot = cookieValue.indexOf('.');
  if (dot <= 0 || dot >= cookieValue.length - 1) return null;
  const payloadB64 = cookieValue.slice(0, dot);
  const sigB64 = cookieValue.slice(dot + 1);

  let payload: CookiePayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as CookiePayload;
  } catch {
    return null;
  }
  if (
    !payload ||
    typeof payload.opId !== 'string' ||
    typeof payload.eventId !== 'string' ||
    typeof payload.csrf !== 'string' ||
    typeof payload.exp !== 'number' ||
    payload.exp <= Date.now()
  ) {
    return null;
  }
  if (expectedEventId && payload.eventId !== expectedEventId) {
    return null;
  }

  const {
    rows: [row],
  } = await db.query<{
    id: string;
    event_id: string;
    station: string;
    operator_name: string;
    email: string;
    access_code_hash: string;
    created_by: string;
  }>(
    `SELECT id,event_id,station,operator_name,email,access_code_hash,created_by
     FROM event_credentialing_operators
     WHERE id=$1 AND event_id=$2 AND active AND revoked_at IS NULL`,
    [payload.opId, payload.eventId],
  );
  if (!row) return null;

  const expectedSig = hmacFor(payloadB64, row.access_code_hash, secretSeed);
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  return {
    opId: row.id,
    eventId: row.event_id,
    station: row.station,
    operatorName: row.operator_name,
    email: row.email,
    createdBy: row.created_by,
    csrfToken: payload.csrf,
  };
}
