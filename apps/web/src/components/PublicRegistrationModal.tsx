import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, setCsrf } from '../api';
import type { ShowcaseEvent } from './EventShowcaseView';
import { formatPhone, PhoneInput } from './LocalizedInputs';
import type { Organization, Page, Sector, Session } from '../types';
import './public-registration-modal.css';

type ModalStep = 'loading' | 'lookup' | 'auth' | 'signup' | 'confirm' | 'already' | 'success';

type MyProfileResponse = {
  name: string;
  googleEmail: string | null;
  institutionalEmail?: string | null;
  identityIssuer?: string | null;
  profile: {
    full_name: string;
    phone: string;
    work_email: string;
    registration_number: string;
    job_title?: string;
    organization_id: string;
    organization_name: string;
    sector_id: string;
    sector_name: string;
  } | null;
  firstAccess: {
    email: string;
    phone: string;
    registration_number: string | null;
    affiliation: string;
  } | null;
};

type IdentifyResponse = {
  mode: 'ldap' | 'password' | 'signup';
  ldapEnabled: boolean;
  passwordLogin: boolean;
};

export default function PublicRegistrationModal({
  open,
  event,
  onClose,
  onRegistered,
  onToast,
}: {
  open: boolean;
  event: ShowcaseEvent;
  onClose: () => void;
  onRegistered: (registrationId: string) => void;
  onToast: (message: string) => void;
}) {
  const [step, setStep] = useState<ModalStep>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [profileData, setProfileData] = useState<MyProfileResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Step 1: Identifier
  const [identifier, setIdentifier] = useState('');
  const [devPersonId, setDevPersonId] = useState('');

  // Step 2A: Auth
  const [authMode, setAuthMode] = useState<'ldap' | 'password'>('ldap');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Step 2B: Quick Public Signup
  const [suName, setSuName] = useState('');
  const [suPhone, setSuPhone] = useState('');
  const [suOrgId, setSuOrgId] = useState('');
  const [suSectorId, setSuSectorId] = useState('');
  const [suJobTitle, setSuJobTitle] = useState('');
  const [suPass, setSuPass] = useState('');
  const [suPassConfirm, setSuPassConfirm] = useState('');
  const [showSuPass, setShowSuPass] = useState(false);

  // Step 3: Profile confirmation
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [sectorId, setSectorId] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');

  // Catalogs & registration result
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [sectorsLoading, setSectorsLoading] = useState(false);
  const [confirmedRegId, setConfirmedRegId] = useState<string | null>(null);
  const [successDesc, setSuccessDesc] = useState(
    'Seus dados foram confirmados e salvos no perfil PRGD, e o comprovante foi enviado para o seu e-mail.',
  );

  const requestKeyRef = useRef<string | null>(null);

  function applyLoadedProfile(data: MyProfileResponse) {
    setProfileData(data);
    if (data.profile) {
      setFullName(data.profile.full_name || data.name);
      setWorkEmail(data.profile.work_email || '');
      setPhone(data.profile.phone || '');
      setOrganizationId(data.profile.organization_id || '');
      setSectorId(data.profile.sector_id || '');
      setJobTitle(data.profile.job_title || '');
      setRegistrationNumber(data.profile.registration_number || '');
      setEditing(false);
    } else {
      setFullName(data.name || '');
      setWorkEmail(data.institutionalEmail || data.firstAccess?.email || data.googleEmail || '');
      setPhone(data.firstAccess?.phone || '');
      setOrganizationId('');
      setSectorId('');
      setJobTitle('');
      setRegistrationNumber(data.firstAccess?.registration_number || '');
      setEditing(true);
    }
  }

  async function loadAuthenticatedState() {
    const [myData, orgPage, regRes] = await Promise.all([
      api<MyProfileResponse>('/api/meu-cadastro'),
      api<Page<Organization>>('/api/meu-cadastro/orgaos?limit=200').catch(() => ({
        items: [],
        nextOffset: null,
      })),
      api<{ registration: { id: string; status: string } | null }>(
        `/api/area-eventos/${event.id}`,
      ).catch(() => ({ registration: null })),
    ]);
    setOrgs(orgPage.items);
    applyLoadedProfile(myData);
    if (regRes.registration?.status === 'confirmed') {
      setConfirmedRegId(regRes.registration.id);
      setStep('already');
    } else {
      setConfirmedRegId(null);
      setStep('confirm');
    }
  }

  useEffect(() => {
    if (!open) return;
    let active = true;
    setStep('loading');
    setError('');
    setInfo('');
    api<Session>('/api/session')
      .then(async (s) => {
        if (!active) return;
        setSession(s);
        setCsrf(s.csrfToken);
        if (s.developmentUsers?.length && !devPersonId) {
          setDevPersonId(s.developmentUsers[0].id);
        }
        if (s.authenticated) {
          await loadAuthenticatedState();
        } else {
          setStep('lookup');
        }
      })
      .catch((err: Error) => {
        if (active) {
          setError(err.message);
          setStep('lookup');
        }
      });
    return () => {
      active = false;
    };
  }, [open, event.id]);

  // Load sectors for either signup or confirm step
  const activeOrgId = step === 'signup' ? suOrgId : step === 'confirm' ? organizationId : '';
  const usePublicCatalog = step === 'signup';
  useEffect(() => {
    if (!open || !activeOrgId) {
      setSectors([]);
      return;
    }
    let active = true;
    setSectorsLoading(true);
    const endpoint = usePublicCatalog
      ? `/api/divulgacao/setores?organizationId=${encodeURIComponent(activeOrgId)}`
      : `/api/meu-cadastro/setores?organizationId=${encodeURIComponent(activeOrgId)}&limit=200`;
    api<Page<Sector>>(endpoint)
      .then((res) => {
        if (active) setSectors(res.items);
      })
      .catch(() => {
        if (active) setSectors([]);
      })
      .finally(() => {
        if (active) setSectorsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, activeOrgId, usePublicCatalog]);

  // Ensure public orgs are loaded when entering signup step
  useEffect(() => {
    if (!open || step !== 'signup' || orgs.length > 0) return;
    api<Page<Organization>>('/api/divulgacao/orgaos')
      .then((res) => setOrgs(res.items))
      .catch(() => {});
  }, [open, step, orgs.length]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const raw = identifier.trim();
    if (raw.length < 2) {
      setError('Informe seu e-mail ou login institucional.');
      return;
    }
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api<IdentifyResponse>('/auth/identificar', { identifier: raw });
      setSession((prev) =>
        prev
          ? { ...prev, ldapEnabled: res.ldapEnabled, passwordLogin: res.passwordLogin }
          : prev,
      );
      setPassword('');
      if (res.mode === 'ldap') {
        setAuthMode('ldap');
        setStep('auth');
      } else if (res.mode === 'password') {
        setAuthMode('password');
        setStep('auth');
      } else if (!res.passwordLogin) {
        setError('O cadastro de conta padrão está indisponível no momento.');
      } else {
        setSuPass('');
        setSuPassConfirm('');
        setStep('signup');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDevLogin() {
    if (!devPersonId || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/auth/development', { personId: devPersonId });
      const s = await api<Session>('/api/session');
      setSession(s);
      setCsrf(s.csrfToken);
      await loadAuthenticatedState();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (authMode === 'ldap' && !session?.ldapEnabled) return;
    if (!password) {
      setError('Informe sua senha.');
      return;
    }
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (authMode === 'ldap') {
        await api('/auth/ldap', { username: identifier.trim(), password, reauth: false });
      } else {
        await api('/auth/senha', {
          email: identifier.trim().toLowerCase(),
          password,
          reauth: false,
        });
      }
      setPassword('');
      const s = await api<Session>('/api/session');
      setSession(s);
      setCsrf(s.csrfToken);
      await loadAuthenticatedState();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotPassword() {
    const email = identifier.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Informe um e-mail válido para recuperar a senha.');
      return;
    }
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await api('/auth/esqueci-senha', { email });
      setInfo('Instruções de redefinição enviadas para o seu e-mail.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSignupSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError('');
    const cleanEmail = identifier.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Informe um e-mail válido para concluir o cadastro.');
      return;
    }
    if (suName.trim().length < 3) {
      setError('Informe seu nome completo (mínimo 3 caracteres).');
      return;
    }
    const phoneDigits = suPhone.replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 11) {
      setError('Informe um telefone/WhatsApp válido com DDD (10 ou 11 dígitos).');
      return;
    }
    if (!suOrgId || !suSectorId) {
      setError('Selecione seu órgão e setor de atuação.');
      return;
    }
    if (suPass.length < 12 || /^\d+$/.test(suPass)) {
      setError('A senha deve ter pelo menos 12 caracteres e incluir letras ou símbolos.');
      return;
    }
    if (suPass !== suPassConfirm) {
      setError('As senhas digitadas não coincidem.');
      return;
    }
    setBusy(true);
    try {
      const signup = await api<{ ok: boolean; csrfToken?: string }>('/auth/cadastro-publico', {
        name: suName.trim(),
        email: cleanEmail,
        phone: formatPhone(phoneDigits),
        password: suPass,
        organizationId: suOrgId,
        sectorId: suSectorId,
        jobTitle: suJobTitle.trim(),
      });
      if (signup.csrfToken) setCsrf(signup.csrfToken);
      const s = await api<Session>('/api/session');
      setSession(s);
      setCsrf(s.csrfToken);
      if (!requestKeyRef.current) requestKeyRef.current = crypto.randomUUID();
      const created = await api<{ id: string; status: string }>(
        `/api/area-eventos/${event.id}/inscricao`,
        { requestKey: requestKeyRef.current },
      );
      requestKeyRef.current = null;
      setConfirmedRegId(created.id);
      setSuccessDesc(
        'Seu cadastro no PRGD foi criado e sua inscrição foi confirmada! Nas próximas vezes, basta informar seu e-mail e senha.',
      );
      setStep('success');
      onRegistered(created.id);
      onToast('Inscrição confirmada!');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (fullName.trim().length < 3) {
      setError('Informe seu nome completo (mínimo 3 caracteres).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail.trim())) {
      setError('Informe um e-mail institucional válido.');
      return;
    }
    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 11) {
      setError('Informe um telefone/WhatsApp válido com DDD (10 ou 11 dígitos).');
      return;
    }
    if (!organizationId || !sectorId) {
      setError('Selecione seu órgão e setor de atuação.');
      return;
    }
    setBusy(true);
    try {
      const hasSavedProfile = Boolean(profileData?.profile);
      const profileChanged =
        !hasSavedProfile ||
        editing ||
        fullName.trim() !== (profileData?.profile?.full_name ?? '') ||
        workEmail.trim().toLowerCase() !== (profileData?.profile?.work_email ?? '').toLowerCase() ||
        phoneDigits !== (profileData?.profile?.phone ?? '').replace(/\D/g, '') ||
        organizationId !== (profileData?.profile?.organization_id ?? '') ||
        sectorId !== (profileData?.profile?.sector_id ?? '') ||
        jobTitle.trim() !== (profileData?.profile?.job_title ?? '');

      if (profileChanged) {
        await api('/api/meu-cadastro/salvar', {
          name: fullName.trim(),
          phone: formatPhone(phoneDigits),
          workEmail: workEmail.trim().toLowerCase(),
          registrationNumber: registrationNumber.trim(),
          jobTitle: jobTitle.trim(),
          organizationId,
          sectorId,
        });
      }

      if (!requestKeyRef.current) requestKeyRef.current = crypto.randomUUID();
      const created = await api<{ id: string; status: string }>(
        `/api/area-eventos/${event.id}/inscricao`,
        { requestKey: requestKeyRef.current },
      );
      requestKeyRef.current = null;
      setConfirmedRegId(created.id);
      setSuccessDesc(
        'Seus dados foram confirmados e salvos no perfil PRGD, e o comprovante foi enviado para o seu e-mail.',
      );
      setStep('success');
      onRegistered(created.id);
      onToast('Inscrição confirmada!');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const stepLabel =
    step === 'lookup'
      ? 'Passo 1 de 3 · Identificação'
      : step === 'auth'
        ? authMode === 'ldap'
          ? 'Passo 2 de 3 · Senha LDAP / SOGo'
          : 'Passo 2 de 3 · Senha PRGD'
        : step === 'signup'
          ? 'Passo 2 de 2 · Cadastro rápido (sem LDAP)'
          : step === 'confirm'
            ? 'Passo 3 de 3 · Confirmação de dados'
            : step === 'already'
              ? 'Inscrição já realizada'
              : step === 'success'
                ? 'Inscrição concluída'
                : 'Verificando sessão…';

  const fieldsLocked = Boolean(profileData?.profile) && !editing;
  const ldapUnavailable = authMode === 'ldap' && !session?.ldapEnabled;

  return (
    <div
      className="v4-pm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="v4-pm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="v4-pm-dialog">
        <div className="v4-pm-head">
          <div>
            <span className="v4-pm-step">{stepLabel}</span>
            <h2 id="v4-pm-title" className="v4-pm-title">
              {event.title}
            </h2>
          </div>
          <button
            type="button"
            className="v4-pm-close"
            onClick={onClose}
            disabled={busy}
            aria-label="Fechar"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {error && (
          <div className="v4-pm-error" role="alert">
            {error}
          </div>
        )}
        {info && (
          <div className="v4-pm-info" role="status">
            {info}
          </div>
        )}

        {step === 'loading' && (
          <p className="v4-pm-lead" role="status">
            Carregando informações da inscrição…
          </p>
        )}

        {/* Step 1: Identifier-First Lookup */}
        {step === 'lookup' && (
          <form className="v4-pm-form" onSubmit={handleLookup}>
            <p className="v4-pm-lead">
              Informe seu e-mail ou login institucional. Vamos verificar automaticamente se você
              possui acesso único <strong>LDAP/SOGo</strong> ou cadastro no <strong>PRGD</strong>.
            </p>

            <div className="v4-pm-field">
              <label htmlFor="pm-identifier" className="v4-pm-label">
                E-mail ou login institucional
              </label>
              <input
                id="pm-identifier"
                type="text"
                required
                className="v4-pm-input"
                placeholder="Ex.: seu.nome@orgao.pe.gov.br ou seu e-mail"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoFocus
              />
            </div>

            {session?.developmentUsers && session.developmentUsers.length > 0 && (
              <div className="v4-pm-dev-box">
                <span className="v4-pm-hint">
                  Ambiente de desenvolvimento: entrar com usuário local de teste
                </span>
                <div className="v4-pm-dev-row">
                  <select
                    aria-label="Usuário de desenvolvimento"
                    className="v4-pm-select"
                    value={devPersonId}
                    onChange={(e) => setDevPersonId(e.target.value)}
                  >
                    {session.developmentUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="v4-pm-btn-outline"
                    disabled={busy || !devPersonId}
                    onClick={() => void handleDevLogin()}
                  >
                    Entrar
                  </button>
                </div>
              </div>
            )}

            <div className="v4-pm-foot">
              <button
                type="button"
                className="v4-pm-btn-outline"
                onClick={onClose}
                disabled={busy}
              >
                Cancelar
              </button>
              <button type="submit" className="v4-pm-btn-primary" disabled={busy}>
                <span>{busy ? 'Verificando…' : 'Continuar'}</span>
                <span className="material-symbols-outlined" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          </form>
        )}

        {/* Step 2A: Password / LDAP Auth */}
        {step === 'auth' && (
          <form className="v4-pm-form" onSubmit={handleAuthSubmit}>
            <div className={`v4-pm-banner${ldapUnavailable ? ' is-warn' : ''}`}>
              <span className="material-symbols-outlined v4-pm-banner-icon" aria-hidden="true">
                {ldapUnavailable ? 'info' : 'verified_user'}
              </span>
              <div className="v4-pm-banner-copy">
                <span className="v4-pm-banner-badge">
                  {authMode === 'ldap'
                    ? ldapUnavailable
                      ? 'LDAP / SOGo indisponível no momento'
                      : 'Conta encontrada no LDAP / SOGo'
                    : 'Cadastro encontrado no PRGD (sem LDAP)'}
                </span>
                <p className="v4-pm-banner-text">
                  {authMode === 'ldap'
                    ? ldapUnavailable
                      ? 'A integração LDAP da ATI ainda não foi ativada neste ambiente. Você pode entrar com sua Conta Padrão PRGD ou concluir um cadastro rápido.'
                      : 'Informe sua senha institucional do LDAP/SOGo para carregar seus dados.'
                    : 'Este e-mail não possui LDAP, mas já está cadastrado no PRGD. Digite sua senha do PRGD.'}
                </p>
              </div>
            </div>

            <div className="v4-pm-id-chip">
              <span className="v4-pm-id-val">{identifier.trim()}</span>
              <button
                type="button"
                className="v4-pm-link-btn"
                onClick={() => {
                  setError('');
                  setInfo('');
                  setStep('lookup');
                }}
              >
                Trocar
              </button>
            </div>

            {!ldapUnavailable && (
              <div className="v4-pm-field">
                <div className="v4-pm-field-head">
                  <label htmlFor="pm-auth-pass" className="v4-pm-label">
                    {authMode === 'ldap' ? 'Senha LDAP / SOGo' : 'Senha da conta PRGD'}
                  </label>
                  {authMode === 'password' && (
                    <button
                      type="button"
                      className="v4-pm-link-btn"
                      onClick={() => void handleForgotPassword()}
                      disabled={busy}
                    >
                      Esqueci minha senha
                    </button>
                  )}
                </div>
                <div className="v4-pm-pass-wrap">
                  <input
                    id="pm-auth-pass"
                    type={showPass ? 'text' : 'password'}
                    required
                    className="v4-pm-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    autoFocus
                  />
                  <button
                    type="button"
                    className="v4-pm-eye-btn"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {showPass ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <div className="v4-pm-switch-row">
              {authMode === 'ldap' && session?.passwordLogin && (
                <>
                  <button
                    type="button"
                    className="v4-pm-link-btn"
                    onClick={() => {
                      setError('');
                      setInfo('');
                      setAuthMode('password');
                    }}
                  >
                    Entrar com senha PRGD
                  </button>
                  {identifier.includes('@') && (
                    <button
                      type="button"
                      className="v4-pm-link-btn"
                      onClick={() => {
                        setError('');
                        setInfo('');
                        setStep('signup');
                      }}
                    >
                      Criar conta padrão (sem LDAP)
                    </button>
                  )}
                </>
              )}
              {authMode === 'password' && session?.ldapEnabled && (
                <button
                  type="button"
                  className="v4-pm-link-btn"
                  onClick={() => {
                    setError('');
                    setInfo('');
                    setAuthMode('ldap');
                  }}
                >
                  Autenticar com LDAP / SOGo
                </button>
              )}
            </div>

            <div className="v4-pm-foot">
              <button
                type="button"
                className="v4-pm-btn-outline"
                onClick={() => {
                  setError('');
                  setInfo('');
                  setStep('lookup');
                }}
                disabled={busy}
              >
                Voltar
              </button>
              {!ldapUnavailable && (
                <button type="submit" className="v4-pm-btn-primary" disabled={busy}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    lock_open
                  </span>
                  <span>
                    {busy
                      ? 'Autenticando…'
                      : authMode === 'ldap'
                        ? 'Autenticar com LDAP'
                        : 'Entrar no PRGD'}
                  </span>
                </button>
              )}
            </div>
          </form>
        )}

        {/* Step 2B: Quick Public Signup (No LDAP, no PRGD account yet) */}
        {step === 'signup' && (
          <form className="v4-pm-form" onSubmit={handleSignupSubmit}>
            <div className="v4-pm-banner is-neutral">
              <span className="material-symbols-outlined v4-pm-banner-icon" aria-hidden="true">
                person_add
              </span>
              <p className="v4-pm-banner-text">
                Não encontramos <strong>{identifier.trim()}</strong> no LDAP nem no PRGD. Complete
                seu cadastro uma única vez com senha para concluir sua inscrição.
              </p>
            </div>

            <div className="v4-pm-field">
              <label htmlFor="pm-su-name" className="v4-pm-label">
                Nome completo
              </label>
              <input
                id="pm-su-name"
                type="text"
                required
                className="v4-pm-input"
                placeholder="Seu nome completo"
                value={suName}
                onChange={(e) => setSuName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="v4-pm-grid-2">
              <div className="v4-pm-field">
                <label htmlFor="pm-su-email" className="v4-pm-label">
                  E-mail
                </label>
                <input
                  id="pm-su-email"
                  type="email"
                  readOnly
                  className="v4-pm-input"
                  value={identifier.trim().toLowerCase()}
                />
              </div>
              <div className="v4-pm-field">
                <label htmlFor="pm-su-phone" className="v4-pm-label">
                  Telefone / WhatsApp
                </label>
                <PhoneInput
                  id="pm-su-phone"
                  className="v4-pm-input is-mono"
                  value={suPhone}
                  onValueChange={setSuPhone}
                  required
                />
              </div>
            </div>

            <div className="v4-pm-grid-2">
              <div className="v4-pm-field">
                <label htmlFor="pm-su-org" className="v4-pm-label">
                  Órgão / Instituição
                </label>
                <select
                  id="pm-su-org"
                  required
                  className="v4-pm-select"
                  value={suOrgId}
                  onChange={(e) => {
                    setSuOrgId(e.target.value);
                    setSuSectorId('');
                  }}
                >
                  <option value="">Selecione o órgão…</option>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code ? `${o.code} — ${o.name}` : o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="v4-pm-field">
                <label htmlFor="pm-su-sector" className="v4-pm-label">
                  Setor
                </label>
                <select
                  id="pm-su-sector"
                  required
                  className="v4-pm-select"
                  value={suSectorId}
                  disabled={!suOrgId || sectorsLoading}
                  onChange={(e) => setSuSectorId(e.target.value)}
                >
                  <option value="">
                    {!suOrgId
                      ? 'Selecione o órgão primeiro'
                      : sectorsLoading
                        ? 'Carregando setores…'
                        : 'Selecione o setor…'}
                  </option>
                  {sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="v4-pm-field">
              <label htmlFor="pm-su-role" className="v4-pm-label">
                Cargo / Função
              </label>
              <input
                id="pm-su-role"
                type="text"
                className="v4-pm-input"
                placeholder="Ex.: Analista, Gestor"
                value={suJobTitle}
                onChange={(e) => setSuJobTitle(e.target.value)}
              />
            </div>

            <div className="v4-pm-grid-2">
              <div className="v4-pm-field">
                <label htmlFor="pm-su-pass" className="v4-pm-label">
                  Criar senha
                </label>
                <div className="v4-pm-pass-wrap">
                  <input
                    id="pm-su-pass"
                    type={showSuPass ? 'text' : 'password'}
                    required
                    minLength={12}
                    className="v4-pm-input"
                    placeholder="Mínimo 12 caracteres"
                    value={suPass}
                    onChange={(e) => setSuPass(e.target.value)}
                  />
                  <button
                    type="button"
                    className="v4-pm-eye-btn"
                    onClick={() => setShowSuPass((v) => !v)}
                    aria-label={showSuPass ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {showSuPass ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>
              <div className="v4-pm-field">
                <label htmlFor="pm-su-pass-confirm" className="v4-pm-label">
                  Confirmar senha
                </label>
                <input
                  id="pm-su-pass-confirm"
                  type={showSuPass ? 'text' : 'password'}
                  required
                  minLength={12}
                  className="v4-pm-input"
                  placeholder="Repita a senha"
                  value={suPassConfirm}
                  onChange={(e) => setSuPassConfirm(e.target.value)}
                />
              </div>
            </div>
            <span className="v4-pm-hint">
              Mínimo de 12 caracteres, sem usar apenas números.
            </span>

            <div className="v4-pm-switch-row">
              {session?.passwordLogin && (
                <button
                  type="button"
                  className="v4-pm-link-btn"
                  onClick={() => {
                    setError('');
                    setAuthMode('password');
                    setStep('auth');
                  }}
                >
                  Já tenho conta padrão PRGD
                </button>
              )}
              {session?.ldapEnabled && (
                <button
                  type="button"
                  className="v4-pm-link-btn"
                  onClick={() => {
                    setError('');
                    setAuthMode('ldap');
                    setStep('auth');
                  }}
                >
                  Autenticar com LDAP / SOGo
                </button>
              )}
            </div>

            <div className="v4-pm-foot is-between is-stack-mobile">
              <button
                type="button"
                className="v4-pm-btn-outline"
                onClick={() => {
                  setError('');
                  setStep('lookup');
                }}
                disabled={busy}
              >
                Voltar
              </button>
              <button type="submit" className="v4-pm-btn-primary" disabled={busy}>
                <span className="material-symbols-outlined" aria-hidden="true">
                  how_to_reg
                </span>
                <span>{busy ? 'Cadastrando…' : 'Cadastrar e confirmar inscrição'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Step 3: Confirm / Update Profile Data */}
        {step === 'confirm' && (
          <form className="v4-pm-form" onSubmit={handleConfirmSubmit}>
            <div className="v4-pm-banner">
              <span className="material-symbols-outlined v4-pm-banner-icon" aria-hidden="true">
                verified_user
              </span>
              <p className="v4-pm-banner-text">
                {profileData?.profile ? (
                  <>
                    <strong>Suas informações estão corretas?</strong> Confira seus dados salvos no
                    PRGD antes de confirmar sua inscrição.
                  </>
                ) : (
                  <>
                    <strong>1º acesso!</strong> Complete seus dados para concluir sua inscrição.
                  </>
                )}
              </p>
            </div>

            <div className="v4-pm-field">
              <label htmlFor="pm-reg-name" className="v4-pm-label">
                Nome completo
              </label>
              <input
                id="pm-reg-name"
                type="text"
                required
                readOnly={fieldsLocked}
                className="v4-pm-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div className="v4-pm-grid-2">
              <div className="v4-pm-field">
                <label htmlFor="pm-reg-email" className="v4-pm-label">
                  E-mail
                </label>
                <input
                  id="pm-reg-email"
                  type="email"
                  required
                  readOnly={fieldsLocked}
                  className="v4-pm-input"
                  value={workEmail}
                  onChange={(e) => setWorkEmail(e.target.value)}
                />
              </div>
              <div className="v4-pm-field">
                <label htmlFor="pm-reg-phone" className="v4-pm-label">
                  Telefone / WhatsApp
                </label>
                <PhoneInput
                  id="pm-reg-phone"
                  className="v4-pm-input is-mono"
                  value={phone}
                  onValueChange={setPhone}
                  disabled={fieldsLocked}
                  required
                />
              </div>
            </div>

            <div className="v4-pm-grid-2">
              <div className="v4-pm-field">
                <label htmlFor="pm-reg-org" className="v4-pm-label">
                  Órgão / Instituição
                </label>
                <select
                  id="pm-reg-org"
                  required
                  className="v4-pm-select"
                  value={organizationId}
                  disabled={fieldsLocked}
                  onChange={(e) => {
                    setOrganizationId(e.target.value);
                    setSectorId('');
                  }}
                >
                  <option value="">Selecione o órgão…</option>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code ? `${o.code} — ${o.name}` : o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="v4-pm-field">
                <label htmlFor="pm-reg-sector" className="v4-pm-label">
                  Setor
                </label>
                <select
                  id="pm-reg-sector"
                  required
                  className="v4-pm-select"
                  value={sectorId}
                  disabled={fieldsLocked || !organizationId || sectorsLoading}
                  onChange={(e) => setSectorId(e.target.value)}
                >
                  <option value="">
                    {!organizationId
                      ? 'Selecione o órgão primeiro'
                      : sectorsLoading
                        ? 'Carregando setores…'
                        : 'Selecione o setor…'}
                  </option>
                  {sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="v4-pm-field">
              <label htmlFor="pm-reg-role" className="v4-pm-label">
                Cargo / Função
              </label>
              <input
                id="pm-reg-role"
                type="text"
                readOnly={fieldsLocked}
                className="v4-pm-input"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
            </div>

            <div className="v4-pm-foot is-between is-stack-mobile">
              {fieldsLocked ? (
                <button
                  type="button"
                  className="v4-pm-btn-outline"
                  onClick={() => setEditing(true)}
                  disabled={busy}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    edit
                  </span>
                  <span>Atualizar dados</span>
                </button>
              ) : (
                <span />
              )}
              <button type="submit" className="v4-pm-btn-primary" disabled={busy}>
                <span className="material-symbols-outlined" aria-hidden="true">
                  check
                </span>
                <span>
                  {busy
                    ? 'Confirmando…'
                    : !profileData?.profile
                      ? 'Salvar perfil e confirmar inscrição'
                      : editing
                        ? 'Salvar e confirmar inscrição'
                        : 'Sim, confirmar inscrição'}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* Step 3B: Already Registered */}
        {step === 'already' && confirmedRegId && (
          <div className="v4-pm-form">
            <div className="v4-pm-banner">
              <span className="material-symbols-outlined v4-pm-banner-icon" aria-hidden="true">
                event_available
              </span>
              <div className="v4-pm-banner-copy">
                <span className="v4-pm-banner-badge">Você já está inscrito neste evento!</span>
                <p className="v4-pm-banner-text">
                  Encontramos uma inscrição ativa em nome de{' '}
                  <strong>{fullName || profileData?.name || 'Participante'}</strong> para{' '}
                  {event.title}.
                </p>
              </div>
            </div>

            <div className="v4-pm-protocol-box">
              <div>
                <span className="v4-pm-hint">Protocolo da inscrição</span>
                <div className="v4-pm-protocol-val">
                  #PRGD-{confirmedRegId.slice(0, 8).toUpperCase()}
                </div>
              </div>
              <span className="v4-pm-confirmed-pill">Vaga confirmada</span>
            </div>

            <div className="v4-pm-foot is-between is-stack-mobile">
              <a href="/#minhas-inscricoes" className="v4-pm-btn-outline">
                <span>Ver todas as inscrições</span>
              </a>
              <a
                href={`/inscricoes/${confirmedRegId}/comprovante`}
                className="v4-pm-btn-primary"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  qr_code_2
                </span>
                <span>Abrir comprovante QR</span>
              </a>
            </div>
          </div>
        )}

        {/* Step 4: Success */}
        {step === 'success' && (
          <div className="v4-pm-success-box">
            <div className="v4-pm-success-icon" aria-hidden="true">
              <span className="material-symbols-outlined">verified</span>
            </div>
            <h3 className="v4-pm-title">Inscrição confirmada!</h3>
            <p className="v4-pm-lead">{successDesc}</p>
            <div className="v4-pm-success-actions">
              {confirmedRegId && (
                <a
                  href={`/inscricoes/${confirmedRegId}/comprovante`}
                  className="v4-pm-btn-primary"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    qr_code_2
                  </span>
                  <span>Abrir comprovante QR</span>
                </a>
              )}
              <a href="/#minhas-inscricoes" className="v4-pm-btn-outline">
                <span>Ver minhas inscrições</span>
              </a>
              <button type="button" className="v4-pm-btn-outline" onClick={onClose}>
                Concluir
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
