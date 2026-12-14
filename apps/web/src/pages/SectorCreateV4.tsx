import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import type { Organization, Page } from '../types';
import './sectors-v4.css';

const AREA_OPTIONS = [
  'Governança Digital e TIC',
  'Segurança da Informação e Privacidade',
  'Processos e Sistemas Corporativos',
  'Relacionamento Institucional',
] as const;

type LinkDraft = {
  key: string;
  organizationId: string;
  responsibleName: string;
  responsibleRole: string;
  responsiblePhone: string;
  responsibleEmail: string;
  employmentType: 'proprio' | 'cedido';
  originOrg: string;
};

function makeRow(organizationId: string): LinkDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    organizationId,
    responsibleName: '',
    responsibleRole: '',
    responsiblePhone: '',
    responsibleEmail: '',
    employmentType: 'proprio',
    originOrg: '',
  };
}

export default function SectorCreateV4({
  onBack,
}: {
  onBack: () => void;
}) {
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [area, setArea] = useState<string>(AREA_OPTIONS[0]);
  const [activeStatus, setActiveStatus] = useState<'Ativo' | 'Inativo'>('Ativo');
  const [description, setDescription] = useState('');
  const [rows, setRows] = useState<LinkDraft[]>([]);

  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3400);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    api<Page<Organization>>('/api/orgaos?limit=100')
      .then((res) => {
        if (!active) return;
        setOrgs(res.items);
        if (res.items.length > 0) {
          const ati = res.items.find((o) => o.code.toUpperCase() === 'ATI') ?? res.items[0];
          setRows([makeRow(ati.id)]);
        }
      })
      .catch((err) => {
        if (active) setError((err as Error).message || 'Não foi possível carregar os órgãos.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function addRow() {
    if (orgs.length === 0) return;
    const used = new Set(rows.map((r) => r.organizationId));
    const nextOrg = orgs.find((o) => !used.has(o.id)) ?? orgs[0];
    setRows((prev) => [...prev, makeRow(nextOrg.id)]);
  }

  function linkAllOrgs() {
    const used = new Set(rows.map((r) => r.organizationId));
    const missing = orgs.filter((o) => !used.has(o.id));
    if (missing.length === 0) {
      showToast('Todos os órgãos do sistema já estão na lista.');
      return;
    }
    setRows((prev) => [...prev, ...missing.map((o) => makeRow(o.id))]);
    showToast(
      `${missing.length} ${
        missing.length === 1 ? 'órgão vinculado' : 'órgãos vinculados'
      } sem responsável definido. Você pode preencher agora ou depois.`,
    );
  }

  function updateRow(key: string, patch: Partial<LinkDraft>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function removeRow(key: string) {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const cleanCode = code.trim().toUpperCase();
      await api('/api/setores-catalogo', {
        code: cleanCode,
        name: name.trim(),
        area,
        description: description.trim(),
        active: activeStatus === 'Ativo',
        links: rows
          .filter((r) => Boolean(r.organizationId))
          .map((r) => ({
            organizationId: r.organizationId,
            responsibleName: r.responsibleName.trim(),
            responsibleRole: r.responsibleRole.trim(),
            responsiblePhone: r.responsiblePhone.trim(),
            responsibleEmail: r.responsibleEmail.trim(),
            employmentType: r.employmentType,
            originOrg: r.employmentType === 'cedido' ? r.originOrg.trim() : '',
          })),
      });
      showToast(`Setor ${cleanCode} cadastrado no catálogo único!`);
      window.setTimeout(() => onBack(), 900);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível cadastrar o setor.');
    } finally {
      setSaving(false);
    }
  }

  const previewCode = code.trim().toUpperCase() || 'LGPD';
  const previewName = name.trim() || 'Novo setor padrão';
  const previewDesc =
    description.trim() ||
    'Preencha os campos ao lado para visualizar como o setor aparecerá no catálogo único.';

  return (
    <div className="v4-sec-page">
      {/* Contextual Back Bar & Header */}
      <section className="v4-sec-header-wrap">
        <a
          href="#setores"
          className="v4-sec-backlink"
          onClick={(e) => {
            e.preventDefault();
            onBack();
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Setores cadastrados</span>
        </a>

        <div className="v4-sec-header-row">
          <div className="v4-sec-header-copy">
            <div className="v4-sec-eyebrow-row">
              <span className="v4-sec-eyebrow-pill">Catálogo único</span>
              <span className="v4-sec-eyebrow-meta">Cadastro sem duplicidade</span>
            </div>
            <h1 className="v4-sec-title">Cadastrar novo setor</h1>
            <p className="v4-sec-sub">
              Crie um setor padrão no catálogo único do PRGD e, se desejar, já vincule os órgãos com
              seus respectivos gestores ou stakeholders.
            </p>
          </div>
          <span className="v4-sec-status-pill">Novo cadastro</span>
        </div>
      </section>

      <ErrorNotice message={error} />

      {loading ? (
        <div className="v4-sec-empty" role="status">
          Carregando órgãos disponíveis…
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="v4-sec-grid-8-4">
          {/* Left (8 cols) */}
          <div className="v4-sec-stack">
            {/* Card 1: Identificação do setor */}
            <div className="v4-sec-card">
              <div className="v4-sec-card-head">
                <h2>Identificação do setor</h2>
              </div>

              <div className="v4-sec-grid-12">
                <div className="v4-sec-field v4-sec-col-3">
                  <label htmlFor="sector-sigla">Sigla única</label>
                  <input
                    id="sector-sigla"
                    type="text"
                    required
                    minLength={2}
                    maxLength={10}
                    className="v4-sec-input is-mono is-upper"
                    placeholder="Ex.: LGPD"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                </div>

                <div className="v4-sec-field v4-sec-col-9">
                  <label htmlFor="sector-nome">Nome completo do setor</label>
                  <input
                    id="sector-nome"
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    className="v4-sec-input"
                    placeholder="Ex.: Encarregado pelo Tratamento de Dados Pessoais"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="sector-area">Eixo de atuação</label>
                  <div className="v4-sec-select-wrap">
                    <select
                      id="sector-area"
                      className="v4-sec-select"
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                    >
                      {AREA_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </div>
                </div>

                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="sector-status">Status no catálogo</label>
                  <div className="v4-sec-select-wrap">
                    <select
                      id="sector-status"
                      className="v4-sec-select"
                      value={activeStatus}
                      onChange={(e) => setActiveStatus(e.target.value as 'Ativo' | 'Inativo')}
                    >
                      <option value="Ativo">Ativo (disponível para vinculação)</option>
                      <option value="Inativo">Inativo (rascunho)</option>
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </div>
                </div>

                <div className="v4-sec-field v4-sec-col-12">
                  <label htmlFor="sector-desc">Competência e descrição resumida</label>
                  <textarea
                    id="sector-desc"
                    rows={3}
                    required
                    minLength={5}
                    maxLength={600}
                    className="v4-sec-textarea"
                    placeholder="Descreva o papel padrão deste setor nos órgãos estaduais..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Card 2: Vincular órgãos e responsáveis */}
            <div className="v4-sec-card">
              <div className="v4-sec-card-head">
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <h2>Vincular órgãos e responsáveis</h2>
                  <p>
                    Opcional no cadastro: vincule órgãos específicos ou todos os órgãos do sistema
                    de uma vez (sem responsável por enquanto).
                  </p>
                </div>
                <div className="v4-sec-links-actions">
                  <button type="button" className="v4-sec-btn-outline" onClick={linkAllOrgs}>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      select_all
                    </span>
                    <span>Vincular todos os órgãos</span>
                  </button>
                  <button type="button" className="v4-sec-btn-tonal" onClick={addRow}>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      add_link
                    </span>
                    <span>Adicionar órgão</span>
                  </button>
                </div>
              </div>

              {rows.length === 0 ? (
                <div className="v4-sec-empty">
                  Nenhum órgão vinculado inicialmente. Clique em "Adicionar órgão" ou cadastre o
                  setor no catálogo para vincular depois.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {rows.map((row, idx) => {
                    const hasResp = row.responsibleName.trim().length > 0;
                    return (
                      <div key={row.key} className="v4-sec-row-box">
                        <div className="v4-sec-row-head">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span
                              style={{
                                fontSize: '12.5px',
                                fontWeight: 600,
                                color: 'var(--v4-primary)',
                              }}
                            >
                              Órgão vinculado #{idx + 1}
                            </span>
                            <span
                              className={
                                hasResp ? 'v4-sec-badge-active' : 'v4-sec-badge-inactive'
                              }
                            >
                              {hasResp ? 'Com responsável' : 'Sem responsável'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="v4-sec-unlink-btn"
                            aria-label="Remover órgão vinculado"
                            onClick={() => removeRow(row.key)}
                          >
                            <span
                              className="material-symbols-outlined"
                              style={{ fontSize: '18px' }}
                              aria-hidden="true"
                            >
                              delete
                            </span>
                          </button>
                        </div>

                        <div className="v4-sec-grid-12">
                          <div className="v4-sec-field v4-sec-col-6">
                            <label>Órgão do sistema</label>
                            <div className="v4-sec-select-wrap">
                              <select
                                aria-label={`Órgão do sistema #${idx + 1}`}
                                className="v4-sec-select is-white"
                                value={row.organizationId}
                                onChange={(e) =>
                                  updateRow(row.key, { organizationId: e.target.value })
                                }
                              >
                                {orgs.map((o) => (
                                  <option key={o.id} value={o.id}>
                                    {o.code ? `${o.code} — ${o.name}` : o.name}
                                  </option>
                                ))}
                              </select>
                              <span className="material-symbols-outlined" aria-hidden="true">
                                expand_more
                              </span>
                            </div>
                          </div>

                          <div className="v4-sec-field v4-sec-col-6">
                            <label>Pessoa responsável (Gestor / Stakeholder)</label>
                            <input
                              type="text"
                              className="v4-sec-input is-white"
                              placeholder="Nome completo"
                              value={row.responsibleName}
                              onChange={(e) =>
                                updateRow(row.key, { responsibleName: e.target.value })
                              }
                            />
                          </div>

                          <div className="v4-sec-field v4-sec-col-4">
                            <label>Cargo / Função</label>
                            <input
                              type="text"
                              className="v4-sec-input is-white"
                              placeholder="Ex.: Encarregado de Dados"
                              value={row.responsibleRole}
                              onChange={(e) =>
                                updateRow(row.key, { responsibleRole: e.target.value })
                              }
                            />
                          </div>

                          <div className="v4-sec-field v4-sec-col-4">
                            <label>Telefone / WhatsApp</label>
                            <input
                              type="tel"
                              maxLength={15}
                              className="v4-sec-input is-white is-mono"
                              placeholder="(81) 99999-0000"
                              value={row.responsiblePhone}
                              onChange={(e) =>
                                updateRow(row.key, {
                                  responsiblePhone: formatPhone(e.target.value),
                                })
                              }
                            />
                          </div>

                          <div className="v4-sec-field v4-sec-col-4">
                            <label>E-mail institucional</label>
                            <input
                              type="email"
                              className="v4-sec-input is-white"
                              placeholder="nome@orgao.pe.gov.br"
                              value={row.responsibleEmail}
                              onChange={(e) =>
                                updateRow(row.key, { responsibleEmail: e.target.value })
                              }
                            />
                          </div>

                          <div className="v4-sec-field v4-sec-col-5">
                            <label>Vínculo funcional</label>
                            <div className="v4-sec-select-wrap">
                              <select
                                aria-label={`Vínculo funcional #${idx + 1}`}
                                className="v4-sec-select is-white"
                                value={row.employmentType}
                                onChange={(e) =>
                                  updateRow(row.key, {
                                    employmentType: e.target.value as 'proprio' | 'cedido',
                                  })
                                }
                              >
                                <option value="proprio">Quadro próprio</option>
                                <option value="cedido">Servidor cedido</option>
                              </select>
                              <span className="material-symbols-outlined" aria-hidden="true">
                                expand_more
                              </span>
                            </div>
                          </div>

                          {row.employmentType === 'cedido' && (
                            <div className="v4-sec-field v4-sec-col-7">
                              <label>Órgão de origem</label>
                              <input
                                type="text"
                                className="v4-sec-input is-white"
                                placeholder="Ex.: ATI-PE, SEPLAG-PE"
                                value={row.originOrg}
                                onChange={(e) => updateRow(row.key, { originOrg: e.target.value })}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right (4 cols): Sticky Live Preview & Actions */}
          <aside className="v4-sec-aside" aria-label="Prévia no catálogo">
            <div className="v4-sec-detail-card">
              <div className="v4-sec-navy-head">
                <div className="v4-sec-navy-left">
                  <span className="v4-sec-navy-code">{previewCode}</span>
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>Prévia no catálogo</span>
                </div>
                <span
                  className={
                    activeStatus === 'Ativo' ? 'v4-sec-badge-active' : 'v4-sec-badge-inactive'
                  }
                >
                  {activeStatus}
                </span>
              </div>

              <div className="v4-sec-detail-body" style={{ gap: '10px' }}>
                <h3
                  style={{
                    margin: 0,
                    fontFamily: 'var(--v4-font-display)',
                    fontSize: '18px',
                    fontWeight: 600,
                    color: 'var(--v4-on-surface)',
                  }}
                >
                  {previewName}
                </h3>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--v4-primary)' }}>
                  {area}
                </span>
                <p className="v4-sec-sub" style={{ fontSize: '13px' }}>
                  {previewDesc}
                </p>

                <div
                  style={{
                    paddingTop: '12px',
                    borderTop: '1px solid var(--v4-outline-variant)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: 'var(--v4-on-surface)',
                      }}
                    >
                      Órgãos vinculados
                    </span>
                    <span className="v4-sec-eyebrow-pill">
                      {rows.length} {rows.length === 1 ? 'órgão' : 'órgãos'}
                    </span>
                  </div>

                  {rows.length === 0 ? (
                    <span style={{ fontSize: '12.5px', color: 'var(--v4-on-surface-variant)' }}>
                      Nenhum órgão vinculado inicialmente.
                    </span>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {rows.slice(0, 6).map((row) => {
                        const org = orgs.find((o) => o.id === row.organizationId);
                        const resp = row.responsibleName.trim();
                        return (
                          <div key={row.key} className="v4-sec-preview-row">
                            <span
                              style={{
                                fontFamily: 'var(--v4-font-mono)',
                                fontSize: '12.5px',
                                color: 'var(--v4-on-surface)',
                                flexShrink: 0,
                              }}
                            >
                              {org?.code || '—'}
                            </span>
                            <span
                              style={{
                                color: resp ? 'var(--v4-on-surface)' : 'var(--v4-on-surface-variant)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {resp || 'Sem responsável'}
                            </span>
                          </div>
                        );
                      })}
                      {rows.length > 6 && (
                        <span
                          style={{ fontSize: '12px', color: 'var(--v4-on-surface-variant)' }}
                        >
                          +{rows.length - 6} órgãos adicionais…
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="v4-sec-card" style={{ padding: '16px', gap: '10px' }}>
              <button type="submit" className="v4-sec-btn-primary" disabled={saving}>
                <span className="material-symbols-outlined" aria-hidden="true">
                  check_circle
                </span>
                <span>{saving ? 'Cadastrando…' : 'Cadastrar setor'}</span>
              </button>
              <a
                href="#setores"
                className="v4-sec-btn-neutral"
                onClick={(e) => {
                  e.preventDefault();
                  onBack();
                }}
              >
                Cancelar e voltar
              </a>
            </div>
          </aside>
        </form>
      )}

      {toast && (
        <div className="v4-sec-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
