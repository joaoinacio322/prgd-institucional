import { useEffect, useRef, useState } from 'react';
import { api, catalogItems } from '../api';
import type { Context, Organization, Sector, Event, AccessProfile } from '../types';
import { ProtectedModal, Form, inputValue, ErrorNotice } from './Interface';
import { profileLabels } from './AccessProfiles';
import { sectorOptions } from './event-sector-options';
type Record = Event & {
  version: number;
  responsible_id: string;
  organization_ids: string[];
  organization_quotas: { organizationId: string; capacity: number }[];
  sector_ids: string[];
  job_titles: string[];
  eligible_profiles: AccessProfile[];
};
type SavedDraft = {
  id: string;
  version: number;
  data: {
    title: string;
    description: string;
    startsAt: string;
    endsAt: string;
    registrationOpensAt: string;
    registrationClosesAt: string;
    location: string;
    capacity: string;
    audience: 'all' | 'restricted';
    organizationIds: string[];
    organizationQuotaEnabled?: boolean;
    organizationQuotas?: { organizationId: string; capacity: string }[];
    sectorIds: string[];
    jobTitles: string;
    eligibleProfiles: AccessProfile[];
    responsibleId: string;
  };
};
function dateInput(s?: string) {
  if (!s) return '';
  const d = new Date(s);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function SectorCheckbox({
  name,
  ids,
  selected,
  onChange,
}: {
  name: string;
  ids: string[];
  selected: string[];
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null),
    count = ids.filter((id) => selected.includes(id)).length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && count < ids.length;
  }, [count, ids.length]);
  return (
    <label>
      <input
        ref={ref}
        aria-label={name}
        type="checkbox"
        checked={count === ids.length}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {name}
        {count > 0 && count < ids.length && (
          <small>
            Seleção parcial: {count} de {ids.length} órgãos escolhidos
          </small>
        )}
      </span>
    </label>
  );
}
export default function EventEditor({
  id,
  draftId,
  ctx,
  onClose,
  onSaved,
}: {
  id?: string;
  draftId?: string;
  ctx: Context;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [record, setRecord] = useState<Record | null>(null),
    [draftRecord, setDraftRecord] = useState<SavedDraft | null>(null),
    [organizations, setOrganizations] = useState<Organization[]>([]),
    [sectors, setSectors] = useState<Sector[]>([]),
    [responsibles, setResponsibles] = useState<{ id: string; full_name: string }[]>([]),
    [audience, setAudience] = useState('all'),
    [orgIds, setOrgIds] = useState<string[]>([]),
    [quotaEnabled, setQuotaEnabled] = useState(false),
    [quotaByOrg, setQuotaByOrg] = useState<{ [organizationId: string]: string }>({}),
    [capacity, setCapacity] = useState('20'),
    [sectorIds, setSectorIds] = useState<string[]>([]),
    [profiles, setProfiles] = useState<AccessProfile[]>([]),
    [orgSearch, setOrgSearch] = useState(''),
    [sectorSearch, setSectorSearch] = useState(''),
    [jobs, setJobs] = useState(''),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      catalogItems<Organization>('/api/orgaos'),
      catalogItems<Sector>('/api/setores'),
      api<{ items: { id: string; full_name: string }[] }>('/api/responsaveis'),
      id
        ? api<Record>('/api/eventos/' + id + '/edicao')
        : draftId
          ? api<SavedDraft>('/api/eventos/rascunhos/' + draftId)
          : Promise.resolve(null),
    ])
      .then(([o, s, r, e]) => {
        if (!active) return;
        setOrganizations(o);
        setSectors(s);
        setResponsibles(r.items);
        const savedEvent = id ? (e as Record | null) : null;
        const savedDraft = draftId ? (e as SavedDraft | null) : null;
        setRecord(savedEvent);
        setDraftRecord(savedDraft);
        setAudience(savedDraft?.data.audience || savedEvent?.audience || 'all');
        setOrgIds(savedDraft?.data.organizationIds || savedEvent?.organization_ids || []);
        setQuotaEnabled(
          savedDraft?.data.organizationQuotaEnabled ??
            savedEvent?.organization_quota_enabled ??
            false,
        );
        setQuotaByOrg(
          Object.fromEntries(
            (savedDraft?.data.organizationQuotas || savedEvent?.organization_quotas || []).map(
              (q) => [q.organizationId, String(q.capacity)],
            ),
          ),
        );
        setCapacity(savedDraft?.data.capacity ?? (savedEvent ? (savedEvent.capacity === null ? '' : String(savedEvent.capacity)) : '20'));
        setSectorIds(savedDraft?.data.sectorIds || savedEvent?.sector_ids || []);
        setProfiles(savedDraft?.data.eligibleProfiles || savedEvent?.eligible_profiles || []);
        setJobs(savedDraft?.data.jobTitles || savedEvent?.job_titles.join('\n') || '');
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, draftId, revision]);
  function chooseOrganizations(ids: string[]) {
    setOrgIds(ids);
    setSectorIds((old) =>
      old.filter((id) => sectors.some((s) => s.id === id && ids.includes(s.organization_id))),
    );
  }
  async function save(form: FormData, publish = false) {
    if (busy || loading) return;
    if (!inputValue(form, 'title') || !inputValue(form, 'description')) {
      setError('Informe título e descrição para criar ou publicar o evento.');
      return;
    }
    if (audience === 'restricted' && !orgIds.length) {
      setError('Selecione ao menos um órgão do público restrito.');
      return;
    }
    const quotaTotal = orgIds.reduce((sum, org) => sum + Number(quotaByOrg[org] || 0), 0);
    if (
      quotaEnabled &&
      (audience !== 'restricted' ||
        orgIds.some((org) => !/^[1-9]\d*$/.test(quotaByOrg[org] || '')) ||
        (capacity !== '' && quotaTotal > Number(capacity)))
    ) {
      setError('Informe uma cota positiva para cada órgão sem ultrapassar a capacidade total.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = {
        title: inputValue(form, 'title'),
        description: inputValue(form, 'description'),
        startsAt: new Date(inputValue(form, 'startsAt')).toISOString(),
        endsAt: inputValue(form, 'endsAt')
          ? new Date(inputValue(form, 'endsAt')).toISOString()
          : null,
        registrationOpensAt: new Date(inputValue(form, 'opensAt')).toISOString(),
        registrationClosesAt: new Date(inputValue(form, 'closesAt')).toISOString(),
        location: inputValue(form, 'location'),
        capacity: inputValue(form, 'capacity') === '' ? null : Number(inputValue(form, 'capacity')),
        organizationQuotaEnabled: quotaEnabled,
        organizationQuotas: quotaEnabled
          ? orgIds.map((organizationId) => ({
              organizationId,
              capacity: Number(quotaByOrg[organizationId]),
            }))
          : [],
        responsibleId: inputValue(form, 'responsibleId'),
        status:
          id && record?.status !== 'draft'
            ? inputValue(form, 'status')
            : publish
              ? 'open'
              : 'draft',
        audience,
        organizationIds: audience === 'restricted' ? orgIds : [],
        sectorIds: audience === 'restricted' ? sectorIds : [],
        eligibleProfiles: audience === 'restricted' ? profiles : [],
        jobTitles:
          audience === 'restricted'
            ? jobs
                .split('\n')
                .map((j) => j.trim())
                .filter(Boolean)
            : [],
      };
      const { status: _status, ...publication } = data;
      if (draftId) {
        await api('/api/eventos/rascunhos/' + draftId + (publish ? '/publicar' : '/criar'), {
          expectedVersion: draftRecord!.version,
          data: publication,
        });
      } else if (id && record?.status === 'draft') {
        await api(
          '/api/eventos/' + id + (publish ? '/publicar' : '/editar'),
          publish
            ? { expectedVersion: record.version, data: publication }
            : {
                expectedVersion: record.version,
                reason: 'Preparação do evento não publicado',
                data,
              },
        );
      } else if (id) {
        await api('/api/eventos/' + id + '/editar', {
          expectedVersion: record!.version,
          reason: inputValue(form, 'reason'),
          data,
        });
      } else {
        await api(publish ? '/api/eventos/publicar' : '/api/eventos', publish ? publication : data);
      }
      onSaved(
        publish
          ? 'Evento publicado para o público definido.'
          : id && record?.status !== 'draft'
            ? 'Evento atualizado. As inscrições existentes e o histórico foram preservados.'
            : 'Evento criado, ainda não publicado.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveDraft(form: FormData) {
    if (busy || loading || id) return;
    setBusy(true);
    setError('');
    try {
      const data = {
        title: inputValue(form, 'title'),
        description: inputValue(form, 'description'),
        startsAt: inputValue(form, 'startsAt'),
        endsAt: inputValue(form, 'endsAt'),
        registrationOpensAt: inputValue(form, 'opensAt'),
        registrationClosesAt: inputValue(form, 'closesAt'),
        location: inputValue(form, 'location'),
        capacity: inputValue(form, 'capacity'),
        organizationQuotaEnabled: quotaEnabled,
        organizationQuotas: quotaEnabled
          ? orgIds.map((organizationId) => ({
              organizationId,
              capacity: quotaByOrg[organizationId] || '',
            }))
          : [],
        responsibleId: inputValue(form, 'responsibleId'),
        audience,
        organizationIds: audience === 'restricted' ? orgIds : [],
        sectorIds: audience === 'restricted' ? sectorIds : [],
        eligibleProfiles: audience === 'restricted' ? profiles : [],
        jobTitles: audience === 'restricted' ? jobs : '',
      };
      await api(
        draftId ? '/api/eventos/rascunhos/' + draftId : '/api/eventos/rascunhos',
        draftId ? { expectedVersion: draftRecord!.version, data } : data,
      );
      onSaved('Rascunho salvo. Você pode reabri-lo e continuar a edição.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const options = sectorOptions(organizations, sectors, orgIds);
  return (
    <ProtectedModal
      title={draftId ? 'Editar rascunho' : id ? 'Editar evento' : 'Criar evento'}
      busy={busy}
      onClose={onClose}
    >
      <ErrorNotice message={error} />
      {loading ? (
        <p role="status">Carregando dados do evento…</p>
      ) : (
        ((!id && !draftId) || record || draftRecord) && (
          <Form
            key={draftRecord?.version || record?.version || 'new'}
            busy={busy}
            onSubmit={save}
            submitLabel={id ? 'Salvar alterações' : 'Criar evento'}
            hideSubmit={!id || record?.status === 'draft'}
          >
            <label>
              Título
              <input
                name="title"
                maxLength={180}
                required
                defaultValue={draftRecord?.data.title || record?.title || ''}
              />
            </label>
            <label>
              Descrição
              <textarea
                name="description"
                maxLength={3000}
                required
                defaultValue={draftRecord?.data.description || record?.description || ''}
              />
            </label>
            <label>
              Início do evento
              <input
                type="datetime-local"
                name="startsAt"
                required
                defaultValue={draftRecord?.data.startsAt || dateInput(record?.starts_at)}
              />
            </label>
            <label>
              Término do evento
              <input
                type="datetime-local"
                name="endsAt"
                aria-label="Término do evento"
                required={!id && !draftId}
                defaultValue={draftRecord?.data.endsAt || dateInput(record?.ends_at ?? undefined)}
              />
              <small>
                Após o término, o evento sai da agenda dos participantes e fica no histórico dos
                inscritos. Sem horário informado, será considerado o fim do dia em Pernambuco.
              </small>
            </label>
            <div className="two-columns">
              <label>
                Abertura das inscrições
                <input
                  type="datetime-local"
                  name="opensAt"
                  required
                  defaultValue={
                    draftRecord?.data.registrationOpensAt ||
                    dateInput(record?.registration_opens_at)
                  }
                />
              </label>
              <label>
                Encerramento das inscrições
                <input
                  type="datetime-local"
                  name="closesAt"
                  required
                  defaultValue={
                    draftRecord?.data.registrationClosesAt ||
                    dateInput(record?.registration_closes_at)
                  }
                />
              </label>
            </div>
            <p className="field-help">Os horários seguem o fuso do seu dispositivo.</p>
            <label>
              Local ou modalidade
              <input
                name="location"
                minLength={3}
                maxLength={200}
                required
                defaultValue={draftRecord?.data.location || record?.location || ''}
              />
            </label>
            <div className="two-columns">
              <label>
                Capacidade
                <input
                  type="number"
                  name="capacity"
                  min={Math.max(1, record?.occupied || 0)}
                  max={10000}
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                />
                <small>Deixe em branco para permitir inscrições sem limite global.</small>
              </label>
              <label>
                Responsável GRGD
                <select
                  aria-label="Responsável GRGD"
                  name="responsibleId"
                  required
                  defaultValue={
                    draftRecord?.data.responsibleId || record?.responsible_id || ctx.personId
                  }
                >
                  {responsibles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {id && record?.status !== 'draft' && (
              <label>
                Situação do evento
                <select aria-label="Situação do evento" name="status" defaultValue={record?.status}>
                  <option value="open">Publicado</option>
                  <option value="closed">Encerrado</option>
                  <option value="cancelled">Cancelado</option>
                </select>
              </label>
            )}
            {id && record?.status === 'draft' && (
              <p className="notice">
                Não publicado: este evento ainda não aparece para os participantes.
              </p>
            )}
            <label>
              Público
              <select
                aria-label="Público"
                value={audience}
                onChange={(e) => {
                  setAudience(e.target.value);
                  if (e.target.value === 'all') setQuotaEnabled(false);
                }}
              >
                <option value="all">Público — divulgação sem login; inscrição com login</option>
                <option value="restricted">Restrito por órgão, setor, cargo ou perfil</option>
              </select>
            </label>
            {audience === 'all' && (
              <p className="notice">
                Ao publicar, título, descrição, local e datas ficarão disponíveis sem login pelo
                link do evento. Revise esses campos e não inclua dados pessoais ou informações internas.
              </p>
            )}
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={quotaEnabled}
                onChange={(e) => {
                  setQuotaEnabled(e.target.checked);
                  if (e.target.checked) setAudience('restricted');
                }}
              />
              Limitar vagas por órgão (inscrições indicadas por gestores)
            </label>
            {audience === 'restricted' && (
              <>
                <fieldset className="lookup-field">
                  <legend>Órgãos elegíveis</legend>
                  <input
                    type="search"
                    aria-label="Buscar órgãos do público"
                    placeholder="Buscar por sigla ou nome"
                    value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                  />
                  <div className="membership-actions">
                    <button
                      type="button"
                      className="text-button"
                      data-form-change
                      onClick={() => chooseOrganizations(organizations.map((o) => o.id))}
                    >
                      Marcar todos os órgãos
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      data-form-change
                      onClick={() => chooseOrganizations([])}
                    >
                      Desmarcar todos os órgãos
                    </button>
                  </div>
                  <p className="field-help">
                    As ações abrangem todos os órgãos ativos, inclusive os que estão fora da busca.
                  </p>
                  <div className="audience-options">
                    {organizations
                      .filter((o) =>
                        (o.code + ' ' + o.name)
                          .toLocaleLowerCase()
                          .includes(orgSearch.toLocaleLowerCase()),
                      )
                      .map((o) => (
                        <label key={o.id}>
                          <input
                            type="checkbox"
                            checked={orgIds.includes(o.id)}
                            onChange={(e) =>
                              chooseOrganizations(
                                e.target.checked
                                  ? [...orgIds, o.id]
                                  : orgIds.filter((id) => id !== o.id),
                              )
                            }
                          />
                          <span>
                            <strong>{o.code}</strong> · {o.name}
                          </span>
                        </label>
                      ))}
                  </div>
                  <small>{orgIds.length} órgão(s) selecionado(s). Selecione ao menos um.</small>
                </fieldset>
                {quotaEnabled && (
                  <fieldset className="lookup-field">
                    <legend>Vagas destinadas aos órgãos</legend>
                    <p className="field-help">
                      Informe uma cota para cada órgão selecionado. A soma não pode exceder a capacidade total quando ela estiver preenchida.
                      O gestor de NSI decide como liberar a cota do órgão aos setores e conclui a distribuição antes de o evento aparecer para eles.
                    </p>
                    <div className="quota-list">
                      {organizations
                        .filter((o) => orgIds.includes(o.id))
                        .map((o) => (
                          <label key={o.id}>
                            {o.code} · {o.name}
                            <input
                              type="number"
                              aria-label={'Vagas para ' + o.code}
                              min={1}
                              max={10000}
                              required
                              value={quotaByOrg[o.id] || ''}
                              onChange={(e) =>
                                setQuotaByOrg((previous) => ({
                                  ...previous,
                                  [o.id]: e.target.value,
                                }))
                              }
                            />
                          </label>
                        ))}
                    </div>
                    <small>
                      Distribuídas:{' '}
                      {orgIds.reduce((sum, org) => sum + Number(quotaByOrg[org] || 0), 0)} de{' '}
                      {capacity === '' ? 'capacidade global sem limite' : Number(capacity) + ' vagas'}.
                    </small>
                  </fieldset>
                )}
                <fieldset className="lookup-field">
                  <legend>Setores elegíveis (opcional)</legend>
                  <p className="field-help">
                    Sem seleção, permite todos os setores dos órgãos escolhidos. Setores presentes
                    em todos os órgãos ativos aparecem uma vez; a seleção mantém os cadastros
                    próprios de cada órgão.
                  </p>
                  <input
                    type="search"
                    aria-label="Buscar setores do público"
                    placeholder="Buscar setor ou órgão"
                    value={sectorSearch}
                    onChange={(e) => setSectorSearch(e.target.value)}
                  />
                  <div className="audience-options">
                    {options
                      .filter((o) =>
                        o.name.toLocaleLowerCase().includes(sectorSearch.toLocaleLowerCase()),
                      )
                      .map((o) => (
                        <SectorCheckbox
                          key={o.key}
                          name={o.name}
                          ids={o.ids}
                          selected={sectorIds}
                          onChange={(checked) =>
                            setSectorIds((old) =>
                              checked
                                ? [...new Set([...old, ...o.ids])]
                                : old.filter((id) => !o.ids.includes(id)),
                            )
                          }
                        />
                      ))}
                    {!options.length && (
                      <p className="field-help">
                        Selecione os órgãos. Os setores precisam estar cadastrados.
                      </p>
                    )}
                  </div>
                  <small>{sectorIds.length} cadastro(s) de setor selecionado(s).</small>
                </fieldset>
                <fieldset className="lookup-field">
                  <legend>Perfis elegíveis (opcional)</legend>
                  <p className="field-help">
                    Sem seleção, permite os colaboradores elegíveis por órgão, setor e cargo. Ao
                    selecionar perfis, somente pessoas com o acesso aprovado e válido escolhido
                    poderão participar. Usuários comuns continuam na área de eventos públicos.
                  </p>
                  <div className="audience-options">
                    {(['nsi_manager', 'sector_manager', 'grgd', 'admin'] as AccessProfile[]).map(
                      (p) => (
                        <label key={p}>
                          <input
                            type="checkbox"
                            checked={profiles.includes(p)}
                            onChange={(e) =>
                              setProfiles((old) =>
                                e.target.checked ? [...old, p] : old.filter((v) => v !== p),
                              )
                            }
                          />
                          <span>{profileLabels[p]}</span>
                        </label>
                      ),
                    )}
                  </div>
                </fieldset>
                <label>
                  Cargos elegíveis (opcional)
                  <textarea
                    aria-label="Cargos elegíveis (opcional)"
                    value={jobs}
                    onChange={(e) => setJobs(e.target.value)}
                    placeholder={'Um cargo por linha. Ex.: Analista de TIC'}
                    maxLength={6050}
                  />
                </label>
                <p className="field-help">
                  Os critérios se acumulam: órgão, setor, cargo e perfil selecionados. Cargo não
                  concede permissão de acesso.
                </p>
              </>
            )}
            {id && record?.status !== 'draft' && (
              <>
                <p className="notice">
                  A edição altera as próximas inscrições. Não cancela inscrições existentes. A
                  capacidade deve comportar as confirmações já registradas.
                </p>
                <label>
                  Motivo da edição
                  <textarea name="reason" required minLength={3} maxLength={300} rows={3} />
                </label>
              </>
            )}
            {(!id || record?.status === 'draft') && (
              <div className="form-actions">
                {!id && (
                  <button
                    className="secondary"
                    type="button"
                    disabled={busy}
                    onClick={(e) => void saveDraft(new FormData(e.currentTarget.form!))}
                  >
                    Salvar rascunho
                  </button>
                )}
                <button className="secondary" type="submit" disabled={busy}>
                  {id ? 'Salvar alterações' : 'Criar evento'}
                </button>
                <button
                  className="primary"
                  type="button"
                  disabled={busy}
                  onClick={(e) => {
                    const form = e.currentTarget.form;
                    if (!form) return;
                    const data = new FormData(form);
                    if (!inputValue(data, 'title') || !inputValue(data, 'description')) {
                      setError('Informe título e descrição para criar ou publicar o evento.');
                      return;
                    }
                    if (form.reportValidity()) void save(data, true);
                  }}
                >
                  Publicar evento
                </button>
              </div>
            )}
          </Form>
        )
      )}
      {error && (
        <button
          className="secondary"
          type="button"
          disabled={busy}
          onClick={() => setRevision((v) => v + 1)}
        >
          Recarregar dados do evento
        </button>
      )}
    </ProtectedModal>
  );
}
