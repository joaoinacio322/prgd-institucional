import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import type { AccessRoleProfile } from './AccountGrantV4';
import './access-permissions-v4.css';

type MatrixKey = 'eventos' | 'checkin' | 'orgaos' | 'doe' | 'acessos';
type MatrixState = Record<MatrixKey, [boolean, boolean, boolean, boolean]>;

const MODULE_ROWS: Array<{ id: MatrixKey; label: string }> = [
  { id: 'eventos', label: 'Eventos, Locais e Inscrições' },
  { id: 'checkin', label: 'Credenciamento e Validador QR' },
  { id: 'orgaos', label: 'Órgãos, Setores e Stakeholders' },
  { id: 'doe', label: 'Monitoramento DOE' },
  { id: 'acessos', label: 'Contas, Perfis e Auditoria' },
];

const SCOPE_OPTIONS = [
  'Global (Todos os órgãos)',
  'Somente órgão do usuário',
  'Somente setor do usuário',
  'Público / Autoatendimento',
] as const;

function emptyMatrix(): MatrixState {
  return {
    eventos: [true, false, false, false],
    checkin: [false, false, false, false],
    orgaos: [false, false, false, false],
    doe: [false, false, false, false],
    acessos: [false, false, false, false],
  };
}

function cloneMatrix(m: MatrixState): MatrixState {
  return {
    eventos: [...(m.eventos ?? [false, false, false, false])] as [boolean, boolean, boolean, boolean],
    checkin: [...(m.checkin ?? [false, false, false, false])] as [boolean, boolean, boolean, boolean],
    orgaos: [...(m.orgaos ?? [false, false, false, false])] as [boolean, boolean, boolean, boolean],
    doe: [...(m.doe ?? [false, false, false, false])] as [boolean, boolean, boolean, boolean],
    acessos: [...(m.acessos ?? [false, false, false, false])] as [boolean, boolean, boolean, boolean],
  };
}

export default function AccessProfilesMatrixV4({
  onBack,
}: {
  onBack: () => void;
}) {
  const [profiles, setProfiles] = useState<AccessRoleProfile[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [activeId, setActiveId] = useState<string | null>(null);
  const [isNewMode, setIsNewMode] = useState(false);

  const [name, setName] = useState('');
  const [scopeLabel, setScopeLabel] = useState<string>('Global (Todos os órgãos)');
  const [description, setDescription] = useState('');
  const [matrix, setMatrix] = useState<MatrixState>(emptyMatrix());

  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3400);
  }

  function applyProfileToForm(p: AccessRoleProfile) {
    setIsNewMode(false);
    setActiveId(p.id);
    setName(p.name);
    setScopeLabel(p.scopeLabel);
    setDescription(p.description);
    setMatrix(cloneMatrix(p.matrix));
  }

  function startNewProfile() {
    setIsNewMode(true);
    setActiveId(null);
    setName('');
    setScopeLabel('Somente órgão do usuário');
    setDescription('');
    setMatrix(emptyMatrix());
  }

  async function loadProfiles(selectId?: string) {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ canManage: boolean; profiles: AccessRoleProfile[] }>(
        '/api/perfis-acesso',
      );
      setCanManage(res.canManage);
      setProfiles(res.profiles);
      const visible = res.profiles.filter((p) => p.slug !== 'padrao');
      const target =
        (selectId ? visible.find((p) => p.id === selectId) : null) ??
        visible.find((p) => p.slug === 'gestor') ??
        visible[0] ??
        res.profiles[0];
      if (target) applyProfileToForm(target);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível carregar os perfis de permissão.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProfiles();
  }, []);

  function toggleCell(mod: MatrixKey, actIdx: number) {
    setMatrix((prev) => {
      const next = cloneMatrix(prev);
      next[mod][actIdx] = !next[mod][actIdx];
      return next;
    });
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!canManage || saving) return;
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: name.trim(),
        scopeLabel,
        description: description.trim(),
        matrix,
      };
      if (isNewMode) {
        const created = await api<AccessRoleProfile>('/api/perfis-acesso', payload, 'POST');
        showToast(`Perfil "${created.name}" criado na matriz de permissões!`);
        await loadProfiles(created.id);
      } else if (activeId) {
        const updated = await api<AccessRoleProfile>(
          `/api/perfis-acesso/${activeId}`,
          payload,
          'PUT',
        );
        showToast(`Permissões do perfil "${updated.name}" atualizadas!`);
        await loadProfiles(updated.id);
      }
    } catch (err) {
      setError((err as Error).message || 'Não foi possível salvar o perfil.');
    } finally {
      setSaving(false);
    }
  }

  const activeProfile = profiles.find((p) => p.id === activeId) ?? null;

  return (
    <div className="v4-ap-page">
      {/* Contextual Back Bar & Header */}
      <section className="v4-ap-header-wrap">
        <a
          href="#acessos"
          className="v4-ap-backlink"
          onClick={(e) => {
            e.preventDefault();
            onBack();
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Acessos e segurança</span>
        </a>

        <div className="v4-ap-header-row">
          <div className="v4-ap-header-copy">
            <div className="v4-ap-eyebrow-row">
              <span className="v4-ap-eyebrow-pill">RBAC · Perfis de acesso</span>
              <span className="v4-ap-eyebrow-meta">Permissões por módulo e ação</span>
            </div>
            <h1 className="v4-ap-title">Configurar perfis e matriz de permissões</h1>
            <p className="v4-ap-sub">
              Crie novos perfis de usuário ou ajuste exatamente o que cada perfil pode visualizar,
              criar, editar, aprovar ou auditar.
            </p>
          </div>

          {canManage && (
            <button type="button" className="v4-ap-btn-primary" onClick={startNewProfile}>
              <span className="material-symbols-outlined" aria-hidden="true">
                add_moderator
              </span>
              <span>Novo perfil</span>
            </button>
          )}
        </div>
      </section>

      <ErrorNotice message={error} />

      {loading && profiles.length === 0 ? (
        <div className="v4-ap-card" role="status">
          <p className="v4-ap-sub">Carregando perfis cadastrados e matriz de permissões…</p>
        </div>
      ) : (
        <section className="v4-ap-grid-4-8">
          {/* Left (4 cols): User Profile Types */}
          <div className="v4-ap-profiles-col">
            <span className="v4-ap-profiles-label">Tipos de perfis cadastrados</span>
            {profiles
              .filter((p) => p.slug !== 'padrao')
              .map((p) => {
              const selected = !isNewMode && p.id === activeId;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`v4-ap-profile-item${selected ? ' is-selected' : ''}`}
                  onClick={() => applyProfileToForm(p)}
                >
                  <div className="v4-ap-profile-item-copy">
                    <span className="v4-ap-profile-item-name">{p.name}</span>
                    <span className="v4-ap-profile-item-meta">
                      {p.scopeLabel} · {p.usersCount}{' '}
                      {p.usersCount === 1 ? 'conta' : 'contas'}
                    </span>
                  </div>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right (8 cols): Profile Definition & Granular Permissions Table */}
          <form onSubmit={handleSave} className="v4-ap-editor-card">
            <div className="v4-ap-navy-head">
              <div className="v4-ap-navy-head-left">
                <span className="material-symbols-outlined" aria-hidden="true">
                  admin_panel_settings
                </span>
                <h2>
                  {isNewMode
                    ? 'Criar novo perfil de usuário'
                    : `Editar perfil: ${activeProfile?.name || name}`}
                </h2>
              </div>
              <span className="v4-ap-navy-pill">
                {isNewMode
                  ? 'Novo perfil'
                  : `${activeProfile?.usersCount ?? 0} ${
                      (activeProfile?.usersCount ?? 0) === 1
                        ? 'usuário vinculado'
                        : 'usuários vinculados'
                    }`}
              </span>
            </div>

            <div className="v4-ap-editor-body">
              <div className="v4-ap-fields-grid">
                <div className="v4-ap-field v4-ap-col-7">
                  <label htmlFor="pf-nome">Nome do perfil</label>
                  <input
                    id="pf-nome"
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    disabled={!canManage}
                    className="v4-ap-input"
                    placeholder="Ex.: Auditor de Eventos"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="v4-ap-field v4-ap-col-5">
                  <label htmlFor="pf-escopo">Escopo padrão</label>
                  <div className="v4-ap-select-wrap">
                    <select
                      id="pf-escopo"
                      disabled={!canManage}
                      className="v4-ap-select"
                      value={scopeLabel}
                      onChange={(e) => setScopeLabel(e.target.value)}
                    >
                      {SCOPE_OPTIONS.map((opt) => (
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

                <div className="v4-ap-field v4-ap-col-12">
                  <label htmlFor="pf-desc">Descrição do papel</label>
                  <input
                    id="pf-desc"
                    type="text"
                    required
                    minLength={5}
                    maxLength={300}
                    disabled={!canManage}
                    className="v4-ap-input"
                    placeholder="Descreva o escopo de atuação deste perfil na plataforma."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
              </div>

              <div className="v4-ap-matrix-section">
                <div className="v4-ap-matrix-head">
                  <strong>Permissões detalhadas por módulo</strong>
                  <span>Marque as ações permitidas para este perfil</span>
                </div>

                <div className="v4-ap-table-wrap">
                  <table className="v4-ap-matrix-table">
                    <thead>
                      <tr>
                        <th>Módulo</th>
                        <th className="is-center">Visualizar</th>
                        <th className="is-center">Criar / Editar</th>
                        <th className="is-center">Publicar / Aprovar</th>
                        <th className="is-center">Exportar / Auditar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {MODULE_ROWS.map((row) => (
                        <tr key={row.id}>
                          <td className="v4-ap-matrix-mod-name">{row.label}</td>
                          {[0, 1, 2, 3].map((idx) => (
                            <td key={idx} className="is-center">
                              <label className="v4-ap-matrix-check">
                                <input
                                  type="checkbox"
                                  aria-label={`${row.label} — ${['Visualizar', 'Criar / Editar', 'Publicar / Aprovar', 'Exportar / Auditar'][idx]}`}
                                  disabled={!canManage}
                                  checked={Boolean(matrix[row.id]?.[idx])}
                                  onChange={() => toggleCell(row.id, idx)}
                                />
                                <span className="v4-ap-matrix-circle" aria-hidden="true">
                                  <span className="material-symbols-outlined">check</span>
                                </span>
                              </label>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="v4-ap-editor-foot">
                <a
                  href="#acessos"
                  className="v4-ap-btn-outline"
                  onClick={(e) => {
                    e.preventDefault();
                    onBack();
                  }}
                >
                  Cancelar
                </a>

                {canManage && (
                  <button type="submit" className="v4-ap-btn-primary" disabled={saving}>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      save
                    </span>
                    <span>{saving ? 'Salvando…' : 'Salvar perfil e permissões'}</span>
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>
      )}

      {toast && (
        <div className="v4-ap-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
