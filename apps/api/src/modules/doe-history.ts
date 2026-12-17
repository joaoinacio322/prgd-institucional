import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { page, pagination } from './catalogs.js';
import { validDoeDate, type DoeDelivery } from './doe-contract.js';
import { monitorSource } from './doe-monitor-contract.js';
import type { MonitorPublication } from './doe-monitor-model.js';

const date = z.string().refine(validDoeDate);
const filters = pagination
  .pick({ limit: true, offset: true })
  .extend({
    de: date.optional(),
    ate: date.optional(),
  })
  .refine(
    ({ de, ate }) =>
      Boolean(de) === Boolean(ate) &&
      (!de || !ate || (de <= ate && Date.parse(ate) - Date.parse(de) < 93 * 86400000)),
    {
      message: 'Selecione um dia ou um intervalo de até 93 dias.',
    },
  );

// Cases have no publication date of their own. The run and document must agree.
export const reviewOnPublicationDate = `EXISTS (
  SELECT 1 FROM doe_monitor_runs r
  CROSS JOIN LATERAL jsonb_array_elements(r.summary->'publications') p
  WHERE r.execution_id=c.execution_id AND $1=ANY(r.worked_dates)
    AND p->>'dataPublicacao'=$1 AND p->'documento'->>'sha256'=c.document_sha256)`;

type Observation = MonitorPublication & { confiavel: boolean };
type Receipt = { date: string; people: string[]; total: number };

function officialPdf(value: string | null) {
  try {
    const url = monitorSource(value);
    return url && /\.pdf$/i.test(new URL(url).pathname) ? url : null;
  } catch {
    return null;
  }
}

function uniquePeople(names: string[]) {
  const unique = new Map<string, string>();
  for (const name of names) {
    const label = name.trim().replace(/\s+/g, ' ');
    const key = label.normalize('NFC').toLocaleLowerCase('pt-BR');
    if (label && !unique.has(key)) unique.set(key, label);
  }
  return [...unique.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function observationsByDocument(items: Observation[]) {
  const documents = new Map<string, Observation>();
  const hashesBySource = new Map<string, Set<string>>();
  for (const {
    documento: { fonte, sha256 },
  } of items) {
    if (!fonte || !sha256) continue;
    const hashes = hashesBySource.get(fonte) ?? new Set<string>();
    hashes.add(sha256);
    hashesBySource.set(fonte, hashes);
  }
  for (const item of items) {
    // An unlocated or unidentified document cannot overwrite a known PDF.
    const source = item.documento.fonte;
    const aliases = source ? hashesBySource.get(source) : undefined;
    const hash = item.documento.sha256 ?? (aliases?.size === 1 ? [...aliases][0] : null);
    const key = hash ? 'sha:' + hash : source ? 'fonte:' + source : item.key;
    const previous = documents.get(key);
    if (!previous || item.lastRegisteredAt >= previous.lastRegisteredAt) {
      documents.set(key, {
        ...item,
        documento: {
          ...item.documento,
          sha256: hash,
          fonte: source ?? previous?.documento.fonte ?? null,
        },
      });
    }
  }
  return [...documents.values()];
}

function partialCoverage(item: Observation) {
  return item.status === 'concluida' && (item.cobertura === 'parcial' || (item.revisoes ?? 0) > 0);
}

function summarizeDay(items: Observation[], total: number) {
  const partial = items.some(partialCoverage);
  const interrupted = items.some((p) => p.status === 'interrompida');
  const unlocated = items.some((p) => p.status === 'nao_localizada');
  const zero =
    total === 0 &&
    items.length > 0 &&
    items.every(
      (p) =>
        p.confiavel &&
        p.status === 'concluida' &&
        !p.cobertura &&
        p.ocorrencias === 0 &&
        p.revisoes === 0 &&
        Boolean(p.documento.sha256 || p.documento.fonte),
    );
  const incomplete = items.some(
    (p) => !p.confiavel || p.status !== 'concluida' || p.ocorrencias === null,
  );
  return {
    total: total || (zero ? 0 : null),
    partial,
    interrupted,
    unlocated,
    awaiting:
      !zero &&
      (incomplete ||
        !items.length ||
        (total === 0 && !partial) ||
        items.some((p) => (p.ocorrencias ?? 0) > total)),
  };
}

const receivedOnDate = `o.search_data->>'dataPublicacao'`;
const publicationObservations = `SELECT p AS publication,
  NOT COALESCE((r.summary->>'conflictingSequence')::boolean,false)
  AND NOT COALESCE((r.summary->>'inconsistentContext')::boolean,false)
  AND NOT COALESCE((r.summary->>'demonstracao')::boolean,false) AS reliable
  FROM doe_monitor_runs r
  CROSS JOIN LATERAL jsonb_array_elements(r.summary->'publications') p
  WHERE r.worked_dates && $1::text[] AND p->>'dataPublicacao'=ANY($1::text[])
  ORDER BY r.sort_epoch,r.id`;

async function observations(db: Pool, dates: string[]) {
  const rows = await db.query<{ publication: MonitorPublication; reliable: boolean }>(
    publicationObservations,
    [dates],
  );
  const byDate = new Map<string, Observation[]>();
  for (const { publication, reliable } of rows.rows) {
    const day = publication.dataPublicacao!;
    const entries = byDate.get(day) ?? [];
    entries.push({ ...publication, confiavel: reliable });
    byDate.set(day, entries);
  }
  return byDate;
}

export async function doeHistoryRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/monitoramento-doe/dias', async (req) => {
    await staffContext(db, req);
    const f = filters.parse(req.query);
    const days = await db.query<{ date: string }>(
      `SELECT d AS date FROM (
        SELECT unnest($3::text[]) AS d
        UNION SELECT unnest(worked_dates) FROM doe_monitor_runs
        UNION SELECT ${receivedOnDate} FROM doe_occurrences o
      ) dates WHERE d IS NOT NULL AND (cardinality($3::text[])=0 OR d=ANY($3::text[]))
      ORDER BY d DESC LIMIT $1 OFFSET $2`,
      [
        f.limit + 1,
        f.offset,
        f.de && f.ate
          ? Array.from(
              { length: (Date.parse(f.ate) - Date.parse(f.de)) / 86400000 + 1 },
              (_, index) =>
                new Date(Date.parse(f.de!) + index * 86400000).toISOString().slice(0, 10),
            )
          : [],
      ],
    );
    const dates = days.rows.map((row) => row.date);
    if (!dates.length) return page([], f.limit, f.offset);
    const [items, receipts] = await Promise.all([
      observations(db, dates),
      db.query<Receipt>(
        `SELECT ${receivedOnDate} AS date,count(*)::int AS total,
                array_agg(DISTINCT o.search_data->>'pessoa' ORDER BY o.search_data->>'pessoa') AS people
         FROM doe_occurrences o WHERE ${receivedOnDate}=ANY($1::text[]) GROUP BY 1`,
        [dates],
      ),
    ]);
    const byDate = new Map(receipts.rows.map((row) => [row.date, row]));
    return page(
      dates.map((day) => {
        const receipt = byDate.get(day);
        return {
          date: day,
          extra: 'nao_verificada' as const,
          people: uniquePeople(receipt?.people ?? []),
          ...summarizeDay(observationsByDocument(items.get(day) ?? []), receipt?.total ?? 0),
        };
      }),
      f.limit,
      f.offset,
    );
  });

  app.get('/api/monitoramento-doe/dias/:date', async (req) => {
    await staffContext(db, req);
    const { date: day } = z.object({ date }).parse(req.params);
    const [items, receipts, pending] = await Promise.all([
      observations(db, [day]),
      db.query<{ payload_json: string }>(
        `SELECT DISTINCT ON (a.details->>'documentSha256') o.payload_json
         FROM doe_occurrences o JOIN audit_events a ON a.resource_id=o.id
         WHERE ${receivedOnDate}=$1 AND a.action='doe.occurrence_received'
           AND a.resource_type='doe_occurrence'
         ORDER BY a.details->>'documentSha256',o.received_at DESC,o.id`,
        [day],
      ),
      db.query<{ total: number; pending: number }>(
        `SELECT count(*)::int AS total,
           count(*) FILTER (WHERE done.case_id IS NULL)::int AS pending FROM doe_monitor_cases c
         LEFT JOIN doe_monitor_case_completions done ON done.case_id=c.id
         WHERE ${reviewOnPublicationDate}`,
        [day],
      ),
    ]);
    const documents = new Map<
      string,
      { source: string | null; status: string; partial: boolean }
    >();
    for (const item of observationsByDocument(items.get(day) ?? [])) {
      const { sha256, fonte } = item.documento;
      if (!sha256 && !fonte) continue;
      documents.set(sha256 ?? fonte!, {
        source: officialPdf(fonte),
        status: item.status,
        partial: partialCoverage(item),
      });
    }
    for (const { payload_json } of receipts.rows) {
      const { documento } = JSON.parse(payload_json) as DoeDelivery;
      const existing = documents.get(documento.sha256);
      const source = officialPdf(documento.fonte);
      if (!existing)
        documents.set(documento.sha256, { source, status: 'recebida', partial: false });
      else if (!existing.source) existing.source = source;
    }
    return { documents: [...documents.values()], reviews: pending.rows[0] };
  });
}
