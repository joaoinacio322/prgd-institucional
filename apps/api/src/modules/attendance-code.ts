import { createHmac } from 'node:crypto';
export const ATTENDANCE_INTERVAL_MS = 30_000;
/** HOTP com HMAC-SHA-256, contador temporal de 30 s e chave exclusiva do evento.
 * A origem do contador é a geração da configuração; a primeira janela tem 30 s.
 * Não há tolerância para janelas anteriores ou futuras.
 */
export function rotatingAttendanceCode(secret: string, startedAt: Date | string, now = Date.now()) {
  const origin = new Date(startedAt).getTime();
  const counter = Math.floor((now - origin) / ATTENDANCE_INTERVAL_MS);
  if (counter < 0 || !Number.isSafeInteger(counter)) return null;
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac('sha256', Buffer.from(secret, 'hex')).update(message).digest();
  const offset = hash[hash.length - 1] & 15;
  const value = hash.readUInt32BE(offset) & 0x7fffffff;
  return {
    code: String(value % 1_000_000).padStart(6, '0'),
    validFrom: origin + counter * ATTENDANCE_INTERVAL_MS,
    expiresAt: origin + (counter + 1) * ATTENDANCE_INTERVAL_MS,
  };
}
