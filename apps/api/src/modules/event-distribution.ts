import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { current, mutate } from './catalogs.js';
import { managerAudience } from './event-audience.js';
import type { AccessContext } from '../auth/access.js';

const params = z.object({ id: z.string().uuid() });
const allocationBody = z.object({
  expectedVersion: z.number().int().min(0),
  reason: z.string().trim().min(5).max(300),
  mode: z.enum(['shared', 'sector']),
  allocations: z.array(z.object({
    sectorId: z.string().uuid(),
    capacity: z.number().int().min(0).max(10000),
  }).strict()).max(1000),
}).strict();

async function eligibleEvent(db: Pool | PoolClient, id: string, ctx: AccessContext, lock = false) {
  ensure(ctx.role === 'manager', 403, 'Distribuição restrita aos gestores do órgão.');
  const record = (await db.query(
    `SELECT e.id,e.status,e.starts_at,e.registration_closes_at,e.allocation_version,e.organization_quota_enabled
     FROM events e WHERE e.id=$1 AND ${managerAudience('$2', '$3', '$4')}
     ${lock ? 'FOR UPDATE OF e' : ''}`,
    [id, ctx.organizationId, ctx.sectorId, ctx.role],
  )).rows[0];
  ensure(record?.organization_quota_enabled, 404, 'Evento com reserva de vagas não encontrado para seu vínculo.');
  return record;
}
async function reservationRows(db: Pool | PoolClient, id: string, ctx: AccessContext) {
  return (await db.query(
    `SELECT s.id AS "sectorId",s.name,s.active,
      (s.active AND (NOT EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=$1)
        OR EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=$1 AND es.sector_id=s.id))) AS eligible,
      coalesce(v.capacity,0)::int AS capacity,
      (SELECT count(*)::int FROM registrations r WHERE r.event_id=$1
        AND r.registration_quota_sector_id=s.id AND r.status='confirmed') AS occupied
     FROM sectors s LEFT JOIN event_sector_reservations v ON v.event_id=$1 AND v.sector_id=s.id
     WHERE s.organization_id=$2 AND (
       (s.active AND (NOT EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=$1)
         OR EXISTS(SELECT 1 FROM event_sectors es WHERE es.event_id=$1 AND es.sector_id=s.id)))
       OR v.sector_id IS NOT NULL)
     ORDER BY s.active DESC,s.name,s.id`,
    [id,ctx.organizationId],
  )).rows as {sectorId:string;name:string;active:boolean;eligible:boolean;capacity:number;occupied:number}[];
}
async function distribution(db: Pool | PoolClient,id:string,ctx:AccessContext,version:number) {
  const rows = await reservationRows(db,id,ctx);
  const release = (await db.query(
    'SELECT mode,completed_at FROM event_organization_releases WHERE event_id=$1 AND organization_id=$2',
    [id,ctx.organizationId],
  )).rows[0];
  if (ctx.sectorId) {
    if (release?.mode === 'shared')
      return {eventId:id,allocationVersion:version,mode:'shared',sector:null};
    const sector = rows.find((s) => s.sectorId === ctx.sectorId);
    ensure(sector,404,'Setor não encontrado.');
    return { eventId:id,allocationVersion:version,mode:release?.mode ?? null,sector:{
      sectorId:sector.sectorId,name:sector.name,capacity:sector.capacity,
      occupied:sector.occupied,available:Math.max(0,sector.capacity-sector.occupied),
    }};
  }
  const quota = (await db.query(
    'SELECT capacity FROM event_organization_quotas WHERE event_id=$1 AND organization_id=$2',
    [id,ctx.organizationId],
  )).rows[0];
  ensure(quota,404,'Cota do órgão não encontrada.');
  const count = (await db.query(
    `SELECT count(*)::int AS occupied,
      count(*) FILTER (WHERE registration_quota_sector_id IS NULL)::int AS direct
     FROM registrations WHERE event_id=$1 AND organization_id=$2 AND status='confirmed'`,
    [id,ctx.organizationId],
  )).rows[0];
  const reservedTotal=rows.reduce((sum,s)=>sum+s.capacity,0);
  return {
    eventId:id,allocationVersion:version,mode:release?.mode ?? null,completedAt:release?.completed_at ?? null,organizationCapacity:quota.capacity,
    organizationOccupied:count.occupied,directOccupied:count.direct,reservedTotal,
    directAvailable:Math.max(0,quota.capacity-reservedTotal-count.direct),
    sectors:rows,
  };
}
export async function eventDistributionRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/eventos/:id/distribuicao',async(req)=>{
    const {id}=params.parse(req.params);
    const ctx=await current(db,req);
    const event=await eligibleEvent(db,id,ctx);
    return distribution(db,id,ctx,event.allocation_version);
  });
  app.post('/api/eventos/:id/distribuicao',async(req)=>{
    const {id}=params.parse(req.params);
    const body=allocationBody.parse(req.body);
    return mutate(db,req,async(client,ctx)=>{
      ensure(ctx.role==='manager' && !ctx.sectorId,403,
        'Somente o gestor de TIC pode distribuir as vagas do órgão.','NSI_REQUIRED');
      const event=await eligibleEvent(client,id,ctx,true);
      ensure(event.status==='open' && event.starts_at>new Date() &&
        event.registration_closes_at>new Date(),409,
        'Este evento não aceita mais alterações na distribuição.','ALLOCATION_CLOSED');
      ensure(event.allocation_version===body.expectedVersion,409,
        'A distribuição mudou. Atualize os dados antes de salvar.','ALLOCATION_CHANGED');
      const rows=await reservationRows(client,id,ctx);
      const desired=new Map(body.allocations.map((r)=>[r.sectorId,r.capacity]));
      ensure(desired.size===body.allocations.length && desired.size===rows.length &&
        rows.every((r)=>desired.has(r.sectorId)),400,
        'Envie a distribuição atual de todos os setores do órgão.','INVALID_SECTOR_ALLOCATIONS');
      for(const row of rows) {
        const capacity=desired.get(row.sectorId)!;
        ensure(capacity>=row.occupied,409,
          'Não é permitido retirar vagas já ocupadas do setor '+row.name+'.',
          'SECTOR_RESERVATION_OCCUPIED');
        ensure(row.eligible || capacity<=row.capacity,409,
          'Não é possível aumentar a reserva de um setor inativo ou fora do público do evento.',
          'SECTOR_NOT_ELIGIBLE');
      }
      const quota=(await client.query(
        'SELECT capacity FROM event_organization_quotas WHERE event_id=$1 AND organization_id=$2',
        [id,ctx.organizationId],
      )).rows[0];
      ensure(quota,404,'Cota do órgão não encontrada.');
      const direct=(await client.query(
        `SELECT count(*)::int AS occupied FROM registrations
         WHERE event_id=$1 AND organization_id=$2 AND status='confirmed'
         AND registration_quota_sector_id IS NULL`,
        [id,ctx.organizationId],
      )).rows[0].occupied as number;
      const total=body.allocations.reduce((sum,a)=>sum+a.capacity,0);
      ensure(body.mode === 'shared' ? total === 0 : total > 0,400,
        body.mode === 'shared'
          ? 'No uso livre não devem existir reservas setoriais.'
          : 'Destine pelo menos uma vaga a um setor antes de concluir.',
        'INVALID_DISTRIBUTION_MODE');
      ensure(total+direct<=quota.capacity,409,
        'As reservas ultrapassam o saldo do órgão destinado a inscrições e setores.',
        'ORGANIZATION_ALLOCATION_FULL');
      const changed=rows.flatMap(row=>{
        const after=desired.get(row.sectorId)!;
        return after===row.capacity?[]:[{
          sectorId:row.sectorId,sectorName:row.name,before:row.capacity,after,
        }];
      });
      const previous = (await client.query(
        'SELECT mode FROM event_organization_releases WHERE event_id=$1 AND organization_id=$2',
        [id,ctx.organizationId],
      )).rows[0];
      if(!changed.length && previous?.mode === body.mode)
        return {ok:true,unchanged:true,allocationVersion:event.allocation_version};
      for(const item of changed) {
        await client.query(
          `INSERT INTO event_sector_reservations(event_id,organization_id,sector_id,capacity,updated_by)
           VALUES($1,$2,$3,$4,$5)
           ON CONFLICT (event_id,sector_id) DO UPDATE
           SET capacity=EXCLUDED.capacity,updated_by=EXCLUDED.updated_by,updated_at=clock_timestamp()`,
          [id,ctx.organizationId,item.sectorId,item.after,ctx.personId],
        );
      }
      await client.query(
        `INSERT INTO event_organization_releases(event_id,organization_id,mode,completed_by)
         VALUES($1,$2,$3,$4) ON CONFLICT (event_id,organization_id) DO UPDATE
         SET mode=EXCLUDED.mode,completed_by=EXCLUDED.completed_by,completed_at=clock_timestamp()`,
        [id,ctx.organizationId,body.mode,ctx.personId],
      );
      await client.query('UPDATE events SET allocation_version=allocation_version+1 WHERE id=$1',[id]);
      await audit(client,ctx,'event.sector_reservations_updated','event',id,{
        organizationId:ctx.organizationId,reason:body.reason,mode:body.mode,previousMode:previous?.mode ?? null,
        previousVersion:event.allocation_version,nextVersion:event.allocation_version+1,
        changes:changed,
      });
      return {ok:true,allocationVersion:event.allocation_version+1,changes:changed.length};
    });
  });
}
