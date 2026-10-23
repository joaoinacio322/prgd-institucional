import { ensure } from '../shared/errors.js';

/** Recebe somente claims de ID token já validadas criptograficamente pela biblioteca OIDC. */
export function verifiedMfa(
  claims: Record<string, unknown> | undefined,
  startedAt: Date,
  now = Date.now(),
) {
  const methods = claims?.amr;
  ensure(
    Array.isArray(methods) &&
      methods.length <= 20 &&
      methods.every((v) => typeof v === 'string') &&
      methods.includes('pwd') &&
      methods.includes('otp'),
    403,
    'O serviço de identidade não comprovou senha e código do Authenticator.',
    'MFA_REQUIRED',
  );
  const seconds = claims?.auth_time;
  ensure(
    typeof seconds === 'number' &&
      Number.isSafeInteger(seconds) &&
      seconds > 0 &&
      seconds * 1000 <= now + 30000 &&
      seconds * 1000 >= startedAt.getTime() - 5000,
    403,
    'Inicie uma entrada nova para confirmar os dois fatores.',
    'FRESH_AUTH_REQUIRED',
  );
  return new Date((seconds as number) * 1000);
}
