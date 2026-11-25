import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import { ensure } from '../shared/errors.js';

/** Credencial de máquina: não cria sessão nem concede permissões de usuário. */
export function authenticateDoeService(req: FastifyRequest, config: Config) {
  ensure(config.DOE_INTEGRACAO_TOKEN, 503, 'Recebimento DOE não habilitado.', 'DOE_NOT_CONFIGURED');
  verifyBearer(req, config.DOE_INTEGRACAO_TOKEN);
}

export function authenticateDoeStakeholders(req: FastifyRequest, config: Config) {
  ensure(
    config.DOE_STAKEHOLDERS_TOKEN,
    503,
    'Consulta de stakeholders DOE não habilitada.',
    'DOE_STAKEHOLDERS_NOT_CONFIGURED',
  );
  verifyBearer(req, config.DOE_STAKEHOLDERS_TOKEN);
}

function verifyBearer(req: FastifyRequest, token: string) {
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(req.headers.authorization ?? '');
  ensure(
    match && timingSafeEqual(Buffer.from(match[1]), Buffer.from(token)),
    401,
    'Credencial de serviço inválida.',
    'DOE_SERVICE_UNAUTHORIZED',
  );
}
