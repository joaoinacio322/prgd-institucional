import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { doeConferenceRoutes } from './doe-conference.js';
import { doeBodyLimit, doeReceivePath, parseDoeDelivery, doeSearchData } from './doe-contract.js';
export async function doeAlertRoutes(app: FastifyInstance, db: Pool) {
  app.post(doeReceivePath, { bodyLimit: doeBodyLimit }, async (req, reply) => {
    ensure(
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json',
      415,
      'Use Content-Type application/json.',
      'DOE_INVALID_CONTENT_TYPE',
    );
    const data = parseDoeDelivery(req.body);
    ensure(
      req.headers['idempotency-key'] === data.ocorrencia.id,
      400,
      'A chave de idempotência deve corresponder à ocorrência.',
      'DOE_INVALID_IDEMPOTENCY_KEY',
    );
    const created = await transaction(db, async (client) => {
      const row = (
        await client.query(
          'INSERT INTO doe_occurrences(id,external_id,payload_json,search_data)VALUES($1,$2,$3,$4) ON CONFLICT(external_id) DO NOTHING RETURNING id',
          [
            randomUUID(),
            data.ocorrencia.id,
            JSON.stringify(data),
            JSON.stringify(doeSearchData(data)),
          ],
        )
      ).rows[0];
      if (!row) {
        const existing = (
          await client.query('SELECT id FROM doe_occurrences WHERE external_id=$1', [
            data.ocorrencia.id,
          ])
        ).rows[0];
        ensure(existing, 500, 'Não foi possível confirmar o recebimento.', 'DOE_RECEIPT_FAILED');
        return false;
      }
      await audit(
        client,
        { personId: null, membershipId: null, organizationId: null },
        'doe.occurrence_received',
        'doe_occurrence',
        row.id,
        {
          service: 'monitor_doe',
          externalId: data.ocorrencia.id,
          documentSha256: data.documento.sha256,
          versaoEsquema: 1,
        },
      );
      return true;
    });
    // A transação já confirmou: nunca devolver ACK de uma gravação ainda pendente.
    return reply.code(created ? 201 : 200).send({ recebido: true, id: data.ocorrencia.id });
  });
  await doeConferenceRoutes(app, db);
}
