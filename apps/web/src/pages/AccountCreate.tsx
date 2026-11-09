import { authUrl } from '../api-origin';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { Session } from '../types';
import { ErrorNotice, Form, ProtectedModal } from '../components/Interface';
import SearchSelect from '../components/SearchSelect';

type Person = { id: string; full_name: string; organization_names: string | null };
const personLabel = (p: Person) =>
  `${p.full_name} · ${p.organization_names || 'Sem participação cadastrada'} · ${p.id.slice(-8)}`;
type Draft = { personMode: 'new' | 'existing'; name: string; personId?: string; subject?: string };

export default function AccountCreate({
  authMode,
  onClose,
  onCreated,
}: {
  authMode: Session['authMode'];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState('');
  const [person, setPerson] = useState<Person | null>(null);
  const [subject, setSubject] = useState('');
  const [settings, setSettings] = useState<{
    authMode: Session['authMode'];
    issuer: string;
  } | null>(null);
  const [error, setError] = useState('');
  const [reauth, setReauth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError('');
    setSettings(null);
    api<{ authMode: Session['authMode']; issuer: string }>('/api/contas/configuracao')
      .then((s) => {
        if (!cancelled) setSettings(s);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [retry]);
  const development = settings?.authMode === 'development';
  async function review() {
    if (!settings || (mode === 'existing' && !person)) return;
    setDraft({
      personMode: mode,
      name: mode === 'new' ? name.trim() : person!.full_name,
      ...(mode === 'existing' ? { personId: person!.id } : {}),
      ...(!development ? { subject } : {}),
    });
    setError('');
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/contas', {
        personMode: draft.personMode,
        ...(draft.personMode === 'new' ? { name: draft.name } : { personId: draft.personId }),
        ...(draft.subject ? { subject: draft.subject } : {}),
      });
      onCreated();
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  return (
    <ProtectedModal
      title={draft ? 'Confirmar cadastro da conta' : 'Nova conta PRGD'}
      busy={busy}
      onClose={onClose}
    >
      <ErrorNotice message={error} />
      {reauth &&
        (authMode === 'development' ? (
          <p className="field-help">
            Feche esta janela, saia da conta e entre novamente como administrador. Depois repita o
            cadastro.
          </p>
        ) : (
          <a className="secondary" href={authUrl(true)}>
            Confirmar novamente minha identidade
          </a>
        ))}
      {!settings ? (
        <>
          {!error && <p role="status">Carregando configuração de acesso…</p>}
          {error && (
            <button className="secondary" onClick={() => setRetry((r) => r + 1)}>
              Tentar novamente
            </button>
          )}
        </>
      ) : draft ? (
        <>
          <dl className="permission-summary">
            <dt>Pessoa</dt>
            <dd>{draft.name}</dd>
            <dt>Cadastro</dt>
            <dd>
              {draft.personMode === 'new'
                ? 'Nova pessoa e nova conta'
                : 'Conta para uma pessoa já cadastrada'}
            </dd>
            <dt>Entrada</dt>
            <dd>
              {development
                ? 'Conta fictícia para o teste local'
                : 'Conta no serviço de identidade configurado'}
            </dd>
            {!development && (
              <>
                <dt>Identificador informado</dt>
                <dd>{draft.subject}</dd>
              </>
            )}
            <dt>Permissões iniciais</dt>
            <dd>
              Eventos públicos. Funções internas e gestão de órgãos dependem de vínculo aprovado.
            </dd>
          </dl>
          <p className="field-help">
            Confira a pessoa e a identidade antes de confirmar. O cadastro não cria usuário no
            provedor nem configura o Authenticator.
          </p>
          <div className="form-actions">
            <button className="secondary" disabled={busy} onClick={() => setDraft(null)}>
              Voltar e ajustar
            </button>
            <button className="primary" disabled={busy} onClick={save}>
              {busy ? 'Cadastrando…' : 'Confirmar cadastro'}
            </button>
          </div>
        </>
      ) : (
        <Form onSubmit={review} busy={busy} submitLabel="Revisar cadastro">
          <p className="field-help">
            Cadastre quem precisa operar o sistema. Participantes de eventos podem continuar apenas
            em Colaboradores, sem conta de login.
          </p>
          <label>
            Origem da pessoa
            <select value={mode} onChange={(e) => setMode(e.target.value as 'new' | 'existing')}>
              <option value="new">Cadastrar uma nova pessoa</option>
              <option value="existing">Usar uma pessoa já cadastrada</option>
            </select>
          </label>
          {mode === 'new' ? (
            <label>
              Nome completo
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={3}
                maxLength={150}
                required
                autoComplete="off"
              />
            </label>
          ) : (
            <SearchSelect
              label="Pessoa sem conta de acesso"
              endpoint="/api/pessoas-sem-conta"
              value={person}
              getLabel={personLabel}
              onChange={setPerson}
              required
            />
          )}
          {mode === 'existing' && (
            <p className="field-help">
              Escolha a pessoa e confira os órgãos exibidos. Pessoas com conta, identidade ou
              histórico de permissão não podem ser associadas por este formulário.
            </p>
          )}
          {development ? (
            <div className="notice">
              Este ambiente cria apenas contas fictícias de teste. A nova pessoa aparecerá no
              seletor da tela de entrada.
            </div>
          ) : (
            <>
              <label>
                Identificador da conta no provedor (sub)
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                  maxLength={255}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <p className="field-help">
                Copie o identificador estável da conta confirmada no serviço de identidade. Não
                deduza esse valor pelo nome ou e-mail. O serviço configurado é {settings.issuer}.
              </p>
              <p className="field-help">
                A conta deve existir no provedor antes deste cadastro. A equipe PRGD ainda precisa
                configurar e homologar a entrada com Authenticator.
              </p>
            </>
          )}
        </Form>
      )}
    </ProtectedModal>
  );
}
