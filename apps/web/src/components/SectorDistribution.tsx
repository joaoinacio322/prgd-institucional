import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Context } from '../types';
import { ErrorNotice, Success } from './Interface';

type Sector = {
  sectorId: string;
  name: string;
  active?: boolean;
  eligible?: boolean;
  capacity: number;
  occupied: number;
  available?: number;
};
type Distribution = {
  eventId: string;
  allocationVersion: number;
  mode?: 'shared' | 'sector' | null;
  completedAt?: string | null;
  organizationCapacity?: number;
  organizationOccupied?: number;
  reservedTotal?: number;
  directOccupied?: number;
  directAvailable?: number;
  sectors?: Sector[];
  sector?: Sector;
};
export default function SectorDistribution({
  eventId,
  ctx,
  onSaved,
}: {
  eventId: string;
  ctx: Context;
  onSaved: () => void;
}) {
  const [data, setData] = useState<Distribution | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<'shared' | 'sector'>('shared');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const result = await api<Distribution>('/api/eventos/' + eventId + '/distribuicao');
    setData(result);
    setMode(result.mode ?? (result.sectors?.some((s) => s.capacity > 0) ? 'sector' : 'shared'));
    setValues(Object.fromEntries((result.sectors ?? []).map((s) => [s.sectorId, String(s.capacity)])));
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<Distribution>('/api/eventos/' + eventId + '/distribuicao')
      .then((result) => {
        if (!active) return;
        setData(result);
        setMode(result.mode ?? (result.sectors?.some((s) => s.capacity > 0) ? 'sector' : 'shared'));
        setValues(Object.fromEntries((result.sectors ?? []).map((s) => [s.sectorId, String(s.capacity)])));
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [eventId, ctx.membershipId]);

  async function save() {
    if (!data?.sectors || busy) return;
    setError('');
    setSuccess('');
    const sectors = data.sectors;
    if (mode === 'sector' && sectors.some((s) => !/^\d+$/.test(values[s.sectorId] ?? ''))) {
      setError('Informe um número inteiro de vagas para cada setor.');
      return;
    }
    const allocations = sectors.map((s) => ({
      sectorId: s.sectorId,
      capacity: mode === 'shared' ? 0 : Number(values[s.sectorId]),
    }));
    if (mode === 'sector' && !allocations.some((s) => s.capacity > 0)) {
      setError('Para liberar por setor, atribua ao menos uma vaga a um setor.');
      return;
    }
    if (allocations.some((s) => !Number.isSafeInteger(s.capacity) || s.capacity > 10000)) {
      setError('A reserva de cada setor deve estar entre zero e 10.000.');
      return;
    }
    if (allocations.reduce((sum, s) => sum + s.capacity, 0) +
      (data.directOccupied ?? 0) > (data.organizationCapacity ?? 0)) {
      setError('A distribuição não pode utilizar vagas já ocupadas diretamente pelo NSI.');
      return;
    }
    if (reason.trim().length < 5) {
      setError('Informe o motivo da distribuição ou transferência de vagas.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/eventos/' + eventId + '/distribuicao', {
        expectedVersion: data.allocationVersion,
        reason: reason.trim(),
        allocations,
        mode,
      });
      await refresh();
      setReason('');
      setSuccess('Liberação concluída. A operação foi registrada na auditoria.');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sector-distribution" aria-label="Distribuição de vagas por setor">
      <h3>{ctx.sectorId ? 'Reserva do seu setor' : 'Distribuição de vagas aos setores'}</h3>
      {loading && <p role="status">Consultando reservas atualizadas…</p>}
      <ErrorNotice message={error} />
      <Success message={success} />
      {data?.mode === 'shared' && ctx.sectorId && (
        <p className="field-help">O gestor concluiu a liberação para todos os setores do seu órgão.</p>
      )}
      {data?.sector && (
        <div className="sector-reservation-summary">
          <strong>{data.sector.name}</strong>
          <span>Atribuídas: {data.sector.capacity}</span>
          <span>Ocupadas: {data.sector.occupied}</span>
          <span>Disponíveis: {data.sector.available}</span>
          <p className="field-help">
            Somente o gestor de NSI pode alterar esta reserva. As vagas dos demais setores
            não ficam disponíveis para inscrição pelo seu vínculo.
          </p>
        </div>
      )}
      {data?.sectors && (
        <>
          <p className="field-help">
            Cota do órgão: {data.organizationCapacity} · Ocupadas: {data.organizationOccupied} ·
            Inscrições diretas do NSI: {data.directOccupied} ·
            Disponíveis ao NSI: {data.directAvailable}
          </p>
          <p className="notice">
            {data.completedAt
              ? 'Liberação concluída. Alterações só passam a valer após uma nova conclusão.'
              : 'Pendente: o evento ainda não está visível aos setores. Escolha como liberar e conclua.'}
          </p>
          <fieldset>
            <legend>Como o órgão vai utilizar sua cota?</legend>
            <label className="checkbox-row">
              <input type="radio" name="distribution-mode" checked={mode === 'shared'}
                onChange={() => setMode('shared')} />
              Uso livre: pessoas vinculadas ao órgão podem se inscrever, dentro da cota do órgão.
            </label>
            <label className="checkbox-row">
              <input type="radio" name="distribution-mode" checked={mode === 'sector'}
                onChange={() => setMode('sector')} />
              Cotas por setor: só os setores com vagas atribuídas veem o evento.
            </label>
          </fieldset>
          {mode === 'sector' && <p className="field-help">
            O saldo não distribuído fica reservado ao NSI. Para transferir vagas, ajuste
            os setores e conclua em uma única operação; vagas ocupadas não podem ser retiradas.
          </p>}
          {mode === 'sector' && <div className="sector-reservation-list">
            {data.sectors.map((s) => (
              <label key={s.sectorId}>
                <span>
                  <strong>{s.name}</strong>
                  <small>
                    {s.occupied} ocupadas · {s.eligible ? 'Setor elegível' : 'Setor inativo ou fora do público'}
                  </small>
                </span>
                <input
                  type="number"
                  aria-label={'Vagas reservadas para ' + s.name}
                  min={s.occupied}
                  max={data.organizationCapacity ?? 10000}
                  step="1"
                  inputMode="numeric"
                  disabled={busy || !s.eligible}
                  value={values[s.sectorId] ?? '0'}
                  onChange={(e) => setValues((old) => ({ ...old, [s.sectorId]: e.target.value }))}
                />
              </label>
            ))}
          </div>}
          {data.sectors.length === 0 && <p>Nenhum setor ativo disponível para reserva.</p>}
          <label>
            Motivo da liberação ou alteração
            <input
              type="text"
              value={reason}
              maxLength={300}
              placeholder="Ex.: Redistribuição para atender a demanda dos setores"
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="sector-reservation-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => void refresh().catch((e) => setError((e as Error).message))}>
              Atualizar saldos
            </button>
            <button type="button" className="primary" disabled={busy || (mode === 'sector' && !data.sectors.length)} onClick={() => void save()}>
              {busy ? 'Concluindo…' : 'Concluir liberação'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
