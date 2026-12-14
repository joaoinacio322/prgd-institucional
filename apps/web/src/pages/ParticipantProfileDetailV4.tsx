import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import './participants-profiles-v4.css';

type ParticipantDetailResponse = {
  person: {
    personId: string;
    fullName: string;
    email: string;
    phone: string;
    organizationId: string | null;
    organizationCode: string;
    organizationName: string;
    sectorId: string | null;
    sectorName: string;
    jobTitle: string;
    registrationNumber: string;
    authMode: 'LDAP' | 'Conta Padrão' | 'Institucional' | 'Cadastro local';
    authModeLabel: string;
    ldapUid: string | null;
    confirmed: boolean;
    lastConfirmedAt: string | null;
    firstRegistrationAt: string | null;
  };
  summary: {
    registrationsCount: number;
    attendancesCount: number;
    attendanceRate: number;
    certificatesCount: number;
    certificatesRate: number;
  };
  canEdit: boolean;
  organizations: Array<{ id: string; code: string; name: string }>;
  history: Array<{
    registrationId: string;
    eventId: string;
    eventTitle: string;
    eventFormat: string;
    location: string;
    startsAt: string;
    endsAt: string;
    eventStatus: string;
    registrationStatus: string;
    registeredAt: string;
    attended: boolean;
    attendedAt: string | null;
    situation: 'Presente' | 'Inscrito' | 'Ausente' | 'Cancelada';
    certificateStatus: 'Emitido' | 'Aguardando' | 'Não emitido';
    canViewReport: boolean;
  }>;
};

const FORMAT_LABELS: Record<string, string> = {
  presencial: 'Presencial',
  hibrido: 'Híbrido',
  online: 'Online',
};

const dateBrFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeBrFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
});

const monthYearFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  month: 'long',
  year: 'numeric',
});

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function fmtPct(v: number) {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

type FormState = {
  fullName: string;
  workEmail: string;
  phone: string;
  organizationId: string;
  jobTitle: string;
};

export default function ParticipantProfileDetailV4({
  personId,
  onBack,
  onNavigate,
}: {
  personId: string;
  onBack: () => void;
  onNavigate: (view: string, eventHash?: string) => void;
}) {
  const [data, setData] = useState<ParticipantDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const [form, setForm] = useState<FormState>({
    fullName: '',
    workEmail: '',
    phone: '',
    organizationId: '',
    jobTitle: '',
  });
  const [initialForm, setInitialForm] = useState<FormState>({
    fullName: '',
    workEmail: '',
    phone: '',
    organizationId: '',
    jobTitle: '',
  });

  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3400);
  }

  function hydrateForm(payload: ParticipantDetailResponse) {
    const next: FormState = {
      fullName: payload.person.fullName,
      workEmail: payload.person.email,
      phone: formatPhone(payload.person.phone),
      organizationId: payload.person.organizationId ?? payload.organizations[0]?.id ?? '',
      jobTitle: payload.person.jobTitle,
    };
    setForm(next);
    setInitialForm(next);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setEditing(false);
    setConfirmOpen(false);
    setDiscardOpen(false);
    api<ParticipantDetailResponse>(`/api/participantes-perfis/${personId}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        hydrateForm(res);
      })
      .catch((err) => {
        if (active) setError((err as Error).message || 'Não foi possível carregar o perfil.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [personId]);

  const isDirty = useMemo(() => {
    return (
      form.fullName !== initialForm.fullName ||
      form.workEmail !== initialForm.workEmail ||
      form.phone !== initialForm.phone ||
      form.organizationId !== initialForm.organizationId ||
      form.jobTitle !== initialForm.jobTitle
    );
  }, [form, initialForm]);

  function startEditing() {
    if (!data) return;
    hydrateForm(data);
    setEditing(true);
  }

  function requestCancelEdit() {
    if (isDirty) {
      setDiscardOpen(true);
    } else {
      setEditing(false);
    }
  }

  function confirmDiscard() {
    setForm(initialForm);
    setDiscardOpen(false);
    setEditing(false);
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isDirty || saving) return;
    setConfirmOpen(true);
  }

  async function confirmSave() {
    if (!data || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await api<ParticipantDetailResponse>(
        `/api/participantes-perfis/${personId}`,
        {
          fullName: form.fullName.trim(),
          workEmail: form.workEmail.trim(),
          phone: form.phone.trim(),
          organizationId: form.organizationId,
          jobTitle: form.jobTitle.trim(),
        },
        'PUT',
      );
      setData(updated);
      hydrateForm(updated);
      setConfirmOpen(false);
      setEditing(false);
      showToast('Dados do participante atualizados e armazenados no PRGD');
    } catch (err) {
      setConfirmOpen(false);
      setError((err as Error).message || 'Não foi possível salvar as alterações.');
    } finally {
      setSaving(false);
    }
  }

  const person = data?.person;
  const summary = data?.summary;

  const heroSubtitle = useMemo(() => {
    if (!person) return '';
    const orgDisplay = person.organizationName
      ? person.organizationCode
        ? `${person.organizationName} (${person.organizationCode})`
        : person.organizationName
      : 'Sem órgão vinculado';
    return person.jobTitle ? `${person.jobTitle} · ${orgDisplay}` : orgDisplay;
  }, [person]);

  const lastConfirmedText = useMemo(() => {
    if (!person?.lastConfirmedAt) return 'Sem registros recentes';
    const dt = new Date(person.lastConfirmedAt);
    return `${dateBrFmt.format(dt)} às ${timeBrFmt.format(dt)}`;
  }, [person?.lastConfirmedAt]);

  const sinceText = useMemo(() => {
    if (!person?.firstRegistrationAt) return 'Nenhuma inscrição registrada';
    return `Desde ${monthYearFmt.format(new Date(person.firstRegistrationAt))}`;
  }, [person?.firstRegistrationAt]);

  return (
    <div className="v4-pp-page">
      {/* Contextual Back Bar */}
      <div className="v4-pp-backbar">
        <a
          href="#participantes"
          className="v4-pp-backlink"
          onClick={(e) => {
            e.preventDefault();
            onBack();
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Participantes</span>
        </a>

        {data?.canEdit && !editing && (
          <button type="button" className="v4-pp-btn-primary" onClick={startEditing}>
            <span className="material-symbols-outlined" aria-hidden="true">
              edit
            </span>
            <span>Editar dados do participante</span>
          </button>
        )}
      </div>

      <ErrorNotice message={error} />

      {loading && !data ? (
        <div className="v4-pp-empty" role="status">
          Carregando perfil completo do participante…
        </div>
      ) : (
        person &&
        summary && (
          <>
            {/* Profile Hero Banner */}
            <section className="v4-pp-hero" aria-label="Resumo do participante">
              <div className="v4-pp-hero-left">
                <div className="v4-pp-hero-avatar" aria-hidden="true">
                  {getInitials(person.fullName)}
                </div>
                <div className="v4-pp-hero-copy">
                  <div className="v4-pp-hero-pills">
                    <span className="v4-pp-hero-pill">Perfil armazenado no PRGD</span>
                    <span className="v4-pp-hero-pill is-soft">{person.authModeLabel}</span>
                  </div>
                  <h1>{person.fullName}</h1>
                  <p>{heroSubtitle}</p>
                </div>
              </div>

              <div className="v4-pp-hero-right">
                <span className="v4-pp-hero-right-label">Última confirmação em inscrição</span>
                <span className="v4-pp-hero-right-val">{lastConfirmedText}</span>
              </div>
            </section>

            {/* 4-Metric Summary Strip */}
            <section className="v4-pp-kpi-grid" aria-label="Indicadores de participação">
              <div className="v4-pp-kpi">
                <span className="v4-pp-kpi-label">Inscrições realizadas</span>
                <span className="v4-pp-kpi-val">{summary.registrationsCount}</span>
                <span className="v4-pp-kpi-meta">{sinceText}</span>
              </div>

              <div className="v4-pp-kpi">
                <span className="v4-pp-kpi-label">Presenças confirmadas</span>
                <span className="v4-pp-kpi-val is-primary">{summary.attendancesCount}</span>
                <span className="v4-pp-kpi-meta is-primary">
                  {fmtPct(summary.attendanceRate)} de comparecimento
                </span>
              </div>

              <div className="v4-pp-kpi">
                <span className="v4-pp-kpi-label">Certificados emitidos</span>
                <span className="v4-pp-kpi-val">{summary.certificatesCount}</span>
                <span className="v4-pp-kpi-meta">
                  {summary.attendancesCount > 0
                    ? `${fmtPct(summary.certificatesRate)} dos eventos presentes`
                    : 'Aguardando presenças'}
                </span>
              </div>

              <div className="v4-pp-kpi is-highlight">
                <span className="v4-pp-kpi-label">Modo de autenticação</span>
                <span className="v4-pp-kpi-val">{person.authMode}</span>
                <span className="v4-pp-kpi-meta">Dados já salvos no PRGD</span>
              </div>
            </section>

            {/* Two-Column Layout: Stored Data (5 cols) + Event History (7 cols) */}
            <section className="v4-pp-detail-grid">
              {/* Left (5 cols): Stored Participant Data Form */}
              <div className="v4-pp-panel">
                <div className="v4-pp-panel-head">
                  <div>
                    <h2>Dados cadastrais armazenados</h2>
                    <p>Carregados do LDAP no 1º acesso e mantidos no PRGD.</p>
                  </div>
                  <span className="v4-pp-status-pill">
                    {person.confirmed ? 'Confirmado' : 'Em verificação'}
                  </span>
                </div>

                <form className="v4-pp-form" onSubmit={handleFormSubmit}>
                  <div className="v4-pp-field">
                    <label htmlFor="pf-name">Nome completo</label>
                    <input
                      id="pf-name"
                      type="text"
                      className="v4-pp-input"
                      disabled={!editing}
                      required
                      minLength={3}
                      maxLength={150}
                      value={form.fullName}
                      onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                    />
                  </div>

                  <div className="v4-pp-field">
                    <label htmlFor="pf-email">E-mail institucional</label>
                    <input
                      id="pf-email"
                      type="email"
                      className="v4-pp-input"
                      disabled={!editing}
                      required
                      maxLength={200}
                      value={form.workEmail}
                      onChange={(e) => setForm((f) => ({ ...f, workEmail: e.target.value }))}
                    />
                  </div>

                  <div className="v4-pp-field">
                    <label htmlFor="pf-phone">Telefone / WhatsApp</label>
                    <input
                      id="pf-phone"
                      type="tel"
                      maxLength={15}
                      className="v4-pp-input is-mono"
                      disabled={!editing}
                      placeholder="(81) 99999-0000"
                      value={form.phone}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, phone: formatPhone(e.target.value) }))
                      }
                    />
                  </div>

                  <div className="v4-pp-field">
                    <label htmlFor="pf-org">Órgão / Secretaria</label>
                    <div className="v4-pp-select-wrap">
                      <select
                        id="pf-org"
                        className="v4-pp-select"
                        disabled={!editing}
                        value={form.organizationId}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, organizationId: e.target.value }))
                        }
                      >
                        {data.organizations.map((org) => (
                          <option key={org.id} value={org.id}>
                            {org.code ? `${org.name} (${org.code})` : org.name}
                          </option>
                        ))}
                      </select>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        expand_more
                      </span>
                    </div>
                  </div>

                  <div className="v4-pp-field">
                    <label htmlFor="pf-role">Cargo / Função</label>
                    <input
                      id="pf-role"
                      type="text"
                      className="v4-pp-input"
                      disabled={!editing}
                      maxLength={120}
                      placeholder="Cargo ou função institucional"
                      value={form.jobTitle}
                      onChange={(e) => setForm((f) => ({ ...f, jobTitle: e.target.value }))}
                    />
                  </div>

                  <div className="v4-pp-field">
                    <label htmlFor="pf-ldap">Identificador LDAP</label>
                    <input
                      id="pf-ldap"
                      type="text"
                      className="v4-pp-input is-mono"
                      readOnly
                      value={person.ldapUid || 'Não vinculado'}
                    />
                  </div>

                  {editing && (
                    <div className="v4-pp-form-actions">
                      <button
                        type="button"
                        className="v4-pp-btn-outline"
                        style={{ height: '40px' }}
                        onClick={requestCancelEdit}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="v4-pp-btn-primary"
                        disabled={!isDirty || saving}
                      >
                        {saving ? 'Salvando…' : 'Salvar alterações'}
                      </button>
                    </div>
                  )}
                </form>
              </div>

              {/* Right (7 cols): Event History */}
              <div className="v4-pp-panel is-table">
                <div className="v4-pp-panel-head">
                  <div>
                    <h2>Histórico de eventos participados</h2>
                    <p>Registro completo de inscrições, presenças e certificados.</p>
                  </div>
                  <span className="v4-pp-results-count">
                    {data.history.length}{' '}
                    {data.history.length === 1 ? 'registro' : 'registros'}
                  </span>
                </div>

                {data.history.length === 0 ? (
                  <div style={{ padding: '24px' }}>
                    <div className="v4-pp-empty">
                      Este participante ainda não possui inscrições registradas em eventos.
                    </div>
                  </div>
                ) : (
                  <div className="v4-pp-table-scroll">
                    <table className="v4-pp-table">
                      <thead>
                        <tr>
                          <th>Evento</th>
                          <th>Data</th>
                          <th>Situação</th>
                          <th>Certificado</th>
                          <th style={{ textAlign: 'right' }}>Relatório</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.history.map((item) => {
                          const sitClass =
                            item.situation === 'Presente'
                              ? 'is-present'
                              : item.situation === 'Inscrito'
                                ? 'is-registered'
                                : 'is-absent';
                          return (
                            <tr key={item.registrationId}>
                              <td>
                                <div className="v4-pp-ev-cell">
                                  <span className="v4-pp-ev-name">{item.eventTitle}</span>
                                  <span className="v4-pp-ev-sub">
                                    {FORMAT_LABELS[item.eventFormat] ?? 'Presencial'} ·{' '}
                                    {item.location}
                                  </span>
                                </div>
                              </td>
                              <td className="v4-pp-td-mono">
                                {dateBrFmt.format(new Date(item.startsAt))}
                              </td>
                              <td>
                                <span className={`v4-pp-sit-pill ${sitClass}`}>
                                  {item.situation}
                                </span>
                              </td>
                              <td>
                                <span
                                  className={
                                    'v4-pp-cert-text' +
                                    (item.certificateStatus === 'Emitido' ? ' is-issued' : '')
                                  }
                                >
                                  {item.certificateStatus}
                                </span>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                {item.situation === 'Inscrito' ? (
                                  <a
                                    href={`#eventos/${item.eventId}/visao-geral`}
                                    className="v4-pp-action-link"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      onNavigate('eventos', `${item.eventId}/visao-geral`);
                                    }}
                                  >
                                    Ver evento
                                  </a>
                                ) : item.canViewReport ? (
                                  <a
                                    href={`#eventos/${item.eventId}/relatorios`}
                                    className="v4-pp-action-link"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      onNavigate('eventos', `${item.eventId}/relatorios`);
                                    }}
                                  >
                                    Ver relatório
                                  </a>
                                ) : (
                                  <span className="v4-pp-meta-muted">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          </>
        )
      )}

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div
          className="v4-pp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pp-confirm-title"
        >
          <div className="v4-pp-modal">
            <div className="v4-pp-modal-top">
              <span className="material-symbols-outlined" aria-hidden="true">
                help
              </span>
              <div>
                <h3 id="pp-confirm-title">Confirmar atualização do perfil?</h3>
                <p>
                  Os dados atualizados serão utilizados automaticamente nas próximas inscrições
                  deste participante após autenticação via LDAP.
                </p>
              </div>
            </div>
            <div className="v4-pp-modal-foot">
              <button
                type="button"
                className="v4-pp-btn-outline"
                style={{ height: '40px' }}
                disabled={saving}
                onClick={() => setConfirmOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="v4-pp-btn-primary"
                disabled={saving}
                onClick={() => void confirmSave()}
              >
                {saving ? 'Salvando…' : 'Confirmar e salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discard Unsaved Changes Modal */}
      {discardOpen && (
        <div
          className="v4-pp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pp-discard-title"
        >
          <div className="v4-pp-modal">
            <div className="v4-pp-modal-top">
              <span className="material-symbols-outlined is-warn" aria-hidden="true">
                warning
              </span>
              <div>
                <h3 id="pp-discard-title">Descartar alterações?</h3>
                <p>
                  Você fez alterações neste formulário. Se fechar agora sem salvar, as informações
                  editadas serão perdidas.
                </p>
              </div>
            </div>
            <div className="v4-pp-modal-foot">
              <button
                type="button"
                className="v4-pp-btn-outline"
                style={{ height: '40px' }}
                onClick={() => setDiscardOpen(false)}
              >
                Continuar editando
              </button>
              <button type="button" className="v4-pp-btn-danger" onClick={confirmDiscard}>
                Descartar e sair
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="v4-pp-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
