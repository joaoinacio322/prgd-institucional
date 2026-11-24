import { createHash } from 'node:crypto';
import { z } from 'zod';
import { monitorSource } from './doe-monitor-contract.js';

export const doeMonitorReviewPath = '/api/integracao/doe/monitoramento/revisoes';
export const doeMonitorReviewBodyLimit = 32 * 1024;
export const documentHash = z.string().regex(/^[a-f0-9]{64}$/);

export const validReviewText = (value: string) => !/[\u0000\uD800-\uDFFF]/u.test(value);

function literal(max: number) {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((value) => {
      // PostgreSQL jsonb requer Unicode válido. Preserve todos os caracteres aceitos.
      return Boolean(value.trim()) && validReviewText(value);
    });
}
const officialPdf = z
  .string()
  .max(1024)
  .refine((value) => {
    try {
      return monitorSource(value) === value && /\.pdf$/i.test(new URL(value).pathname);
    } catch {
      return false;
    }
  });
export const monitorReviewDelivery = z
  .object({
    versaoEsquema: z.literal(1),
    id: z.string().regex(/^doe-revisao-v1-[a-f0-9]{64}$/),
    execucaoId: z.string().regex(/^doe-exec-[0-9a-f-]{36}$/),
    documento: z.object({ sha256: documentHash, fonte: officialPdf }).strict(),
    chaveCaso: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    motivo: literal(500),
    segmentos: z
      .array(
        z
          .object({
            pagina: z.number().int().min(1).max(10000),
            coluna: z.number().int().min(1).max(16).optional(),
            trechoLiteral: literal(2000),
          })
          .strict(),
      )
      .min(1)
      .max(8),
  })
  .strict();
export type MonitorReviewDelivery = z.infer<typeof monitorReviewDelivery>;

export function monitorReviewId(
  delivery: Pick<MonitorReviewDelivery, 'execucaoId' | 'documento' | 'chaveCaso'>,
) {
  const { execucaoId, documento, chaveCaso } = delivery;
  return (
    'doe-revisao-v1-' +
    createHash('sha256').update(`${execucaoId}\n${documento.sha256}\n${chaveCaso}`).digest('hex')
  );
}
