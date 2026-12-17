import {
  passwordRoutes,
  type SendInvitation,
  type SendPasswordReset,
} from './auth/password-routes.js';
import type { LdapAuthenticator } from './auth/ldap.js';
import { venueRoutes } from './modules/venues.js';
import { doeMonitorPath } from './modules/doe-monitor-contract.js';
import { doeMonitorReviewPath } from './modules/doe-monitor-review-contract.js';
import { doeMonitorReviewRoutes } from './modules/doe-monitor-reviews.js';
import { doeMonitorRoutes } from './modules/doe-monitor.js';
import { doeHistoryRoutes } from './modules/doe-history.js';
import { authenticateDoeService, authenticateDoeStakeholders } from './auth/doe-service.js';
import { doeStakeholdersPath, doeStakeholderRoutes } from './modules/doe-stakeholders.js';
import { doeReceivePath } from './modules/doe-contract.js';
import { doeAlertRoutes } from './modules/doe-alerts.js';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { viewerFor } from './auth/access.js';
import { SESSION_COOKIE } from './auth/session.js';
import { ensure, AppError } from './shared/errors.js';
import { authRoutes } from './auth/routes.js';
import { membershipRoutes } from './modules/memberships.js';
import { sessionRoutes } from './modules/sessions.js';
import { auditHistoryRoutes } from './modules/audit-history.js';
import { accountRoutes } from './modules/accounts.js';
import { accessRoleProfileRoutes } from './modules/access-role-profiles.js';
import { stakeholderRoutes } from './modules/stakeholders.js';
import { accessChangeRoutes } from './modules/access-changes.js';
import { catalogRoutes } from './modules/catalogs.js';
import { sectorCatalogV4Routes } from './modules/sector-catalog-v4.js';
import { portalViewsV4Routes } from './modules/portal-views-v4.js';
import { exportsV4Routes } from './modules/exports-v4.js';
import { catalogChangeRoutes } from './modules/catalog-changes.js';
import { eventShowcaseRoutes } from './modules/event-showcase.js';
import { eventProgramRoutes } from './modules/event-program.js';
import { eventReceiptRoutes } from './modules/event-receipts.js';
import { eventCredentialingRoutes } from './modules/event-credentialing.js';
import {
  readValidatorOperator,
  VALIDATOR_OP_COOKIE,
  validatorSecretSeed,
} from './modules/validator-operator-auth.js';
import { eventOrganizerReportRoutes } from './modules/event-organizer-report.js';
import { participantsProfilesRoutes } from './modules/participants-profiles.js';
import { eventEditorRoutes } from './modules/event-editor.js';
import { attendanceRoutes } from './modules/attendance.js';
import { eventRoutes } from './modules/events.js';
import { eventDistributionRoutes } from './modules/event-distribution.js';
import { registrationRequestRoutes } from './modules/registration-requests.js';
import { selfEventRoutes } from './modules/self-events.js';
import { nsiManagerRoutes } from './modules/nsi-managers.js';
export type BuildAppOptions = {
  ldapAuth?: LdapAuthenticator;
  sendReset?: SendPasswordReset;
};
export async function buildApp(
  config: Config,
  db: Pool,
  sendInvitation?: SendInvitation,
  options?: BuildAppOptions,
) {
  if (config.NODE_ENV === 'production') {
    const demo = await db.query(
      "SELECT 1 FROM identities WHERE issuer='urn:prgd:development' LIMIT 1",
    );
    if (demo.rows.length)
      throw Error(
        'Banco de produção contém identidades fictícias. Use um banco institucional separado.',
      );
  }
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: 'info',
            serializers: {
              req: (req: { method: string; url: string }) => ({
                method: req.method,
                url: req.url.split('?')[0],
              }),
            },
            redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers.set-cookie'],
          },
    trustProxy: config.TRUST_PROXY === 'loopback' ? 'loopback' : false,
    bodyLimit: 32768,
  });
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        fontSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org'],
        connectSrc: ["'self'"],
        frameSrc: ['https://www.openstreetmap.org'],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        baseUri: ["'none'"],
      },
    },
  });
  await app.register(rateLimit, {
    max: config.NODE_ENV === 'test' ? 10000 : 200,
    timeWindow: '1 minute',
  });
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/api') || req.url.startsWith('/auth'))
      reply.header('Cache-Control', 'no-store');
    // Exceções exclusivas das rotas de máquina já resolvidas pelo roteador.
    if (
      req.method === 'POST' &&
      [doeReceivePath, doeMonitorPath, doeMonitorReviewPath].includes(req.routeOptions.url ?? '')
    ) {
      authenticateDoeService(req, config);
      return;
    }
    if (req.method === 'GET' && req.routeOptions.url === doeStakeholdersPath) {
      authenticateDoeStakeholders(req, config);
      return;
    }
    if (
      config.AUTH_MODE === 'disabled' &&
      req.url.startsWith('/api/') &&
      !['/api/health', '/api/session'].includes(req.url.split('?')[0])
    )
      throw new AppError(
        503,
        'O acesso institucional ainda não foi configurado.',
        'AUTH_NOT_CONFIGURED',
      );
    if (
      req.cookies[SESSION_COOKIE] &&
      (req.url.startsWith('/api') || req.url.startsWith('/auth'))
    ) {
      const session = await viewerFor(db, req.cookies[SESSION_COOKIE]);
      const compatible =
        session &&
        ((config.PASSWORD_LOGIN &&
          session.issuer === 'urn:prgd:password' &&
          session.assurance === 'local_password') ||
          (config.LDAP_ENABLED &&
            session.issuer === 'urn:prgd:ldap' &&
            session.assurance === 'ldap') ||
          (config.AUTH_MODE === 'development'
            ? session.issuer === 'urn:prgd:development'
            : (config.AUTH_MODE === 'oidc' &&
                session.issuer === config.OIDC_ISSUER &&
                session.assurance === 'pwd_otp') ||
              (config.AUTH_MODE === 'google' &&
                session.issuer === 'https://accounts.google.com' &&
                session.assurance === 'google')));
      if (!compatible) {
        delete req.cookies[SESSION_COOKIE];
        reply.clearCookie(SESSION_COOKIE, { path: '/' });
      }
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      ensure(
        req.headers.origin === config.APP_ORIGIN,
        403,
        'Origem da requisição não autorizada.',
        'ORIGIN_DENIED',
      );
      if (
        ![
          '/auth/development',
          '/auth/ldap',
          '/auth/identificar',
          '/auth/cadastro-publico',
          '/auth/senha',
          '/auth/primeiro-acesso',
          '/auth/esqueci-senha',
          '/auth/redefinir-senha',
          '/api/eventos/:id/validador/entrar',
        ].includes(req.routeOptions.url ?? '')
      ) {
        const routeUrl = req.routeOptions.url ?? '';
        const viewer = await viewerFor(db, req.cookies[SESSION_COOKIE]);
        if (viewer) {
          ensure(
            req.headers['x-csrf-token'] === viewer.csrfToken,
            403,
            'Confirmação de segurança inválida. Recarregue a página.',
            'CSRF_DENIED',
          );
        } else if (
          ['/api/eventos/:id/validador/validar', '/api/eventos/:id/validador/sair'].includes(
            routeUrl,
          )
        ) {
          const eventParamId = (req.params as { id?: string } | undefined)?.id;
          const op = await readValidatorOperator(
            db,
            req.cookies[VALIDATOR_OP_COOKIE],
            eventParamId,
            validatorSecretSeed(config),
          );
          ensure(op, 401, 'Sua sessão do validador expirou. Entre novamente.', 'AUTH_REQUIRED');
          ensure(
            req.headers['x-csrf-token'] === op.csrfToken,
            403,
            'Confirmação de segurança inválida. Recarregue a página.',
            'CSRF_DENIED',
          );
        } else {
          ensure(false, 401, 'Sua sessão expirou. Entre novamente.', 'AUTH_REQUIRED');
        }
      }
    }
  });
  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { status: 'ok', version: '0.1.0', database: 'postgresql' };
  });
  await doeAlertRoutes(app, db);
  await doeMonitorRoutes(app, db);
  await doeHistoryRoutes(app, db);
  await doeMonitorReviewRoutes(app, db);
  await doeStakeholderRoutes(app, db);
  await authRoutes(app, db, config, options?.ldapAuth);
  await passwordRoutes(app, db, config, sendInvitation, options?.sendReset);
  await catalogRoutes(app, db);
  await sectorCatalogV4Routes(app, db);
  await portalViewsV4Routes(app, db);
  await exportsV4Routes(app, db);
  await catalogChangeRoutes(app, db);
  await membershipRoutes(app, db);
  await accountRoutes(app, db, config);
  await accessRoleProfileRoutes(app, db, config, sendInvitation);
  await stakeholderRoutes(app, db, config);
  await accessChangeRoutes(app, db);
  await sessionRoutes(app, db);
  await auditHistoryRoutes(app, db);
  await eventRoutes(app, db, config.EVENT_RECEIPT_EMAIL);
  await venueRoutes(app, db);
  await eventDistributionRoutes(app, db);
  await eventEditorRoutes(app, db);
  await eventShowcaseRoutes(app, db, config.EVENT_MAP_GEOCODER_URL);
  await eventProgramRoutes(app, db);
  await eventReceiptRoutes(app, db, config);
  await eventCredentialingRoutes(app, db, config);
  await eventOrganizerReportRoutes(app, db);
  await participantsProfilesRoutes(app, db);
  await attendanceRoutes(app, db, config);
  await registrationRequestRoutes(app, db);
  await selfEventRoutes(app, db, config.EVENT_RECEIPT_EMAIL);
  await nsiManagerRoutes(app, db);
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) {
      if (error.status === 403)
        req.log.warn({ code: error.code, requestId: req.id }, 'Operação negada');
      return reply.code(error.status).send({ error: error.message, code: error.code });
    }
    if (error instanceof ZodError)
      return reply.code(400).send({
        error: 'Confira os campos informados.',
        code: 'INVALID_INPUT',
        fields: error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      });
    const code = (error as { code?: string }).code;
    if (code === '23505')
      return reply
        .code(409)
        .send({ error: 'Já existe um registro com esses dados.', code: 'DUPLICATE_RECORD' });
    if (code === '23503' || code === '23514')
      return reply.code(400).send({
        error: 'O registro não atende às regras de vínculo ou integridade.',
        code: 'INVALID_RELATION',
      });
    const httpStatus = (error as { statusCode?: number }).statusCode;
    if (httpStatus && [400, 413, 415, 429].includes(httpStatus))
      return reply.code(httpStatus).send({
        error:
          httpStatus === 429
            ? 'Muitas solicitações. Aguarde um momento.'
            : 'Requisição inválida ou acima do limite permitido.',
        code: 'REQUEST_REJECTED',
      });
    req.log.error({ code: code ?? 'UNKNOWN', requestId: req.id }, 'Falha interna na operação');
    return reply.code(500).send({
      error: 'Não foi possível concluir a operação. Informe o identificador ao suporte.',
      requestId: req.id,
    });
  });
  const webRoot = resolve(process.cwd(), 'apps/web/dist');
  if (config.NODE_ENV !== 'test' && existsSync(webRoot)) {
    await app.register(staticFiles, { root: webRoot, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api') || req.url.startsWith('/auth'))
        return reply.code(404).send({ error: 'Rota não encontrada.' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
