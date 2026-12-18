import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, setCsrf } from '../api';
import grgdLogo from '../assets/grgd-logo.png';
import type { ShowcaseEvent, ShowcasePage } from '../components/EventShowcaseView';
import { ErrorNotice } from '../components/Interface';
import { formatPhone, PhoneInput } from '../components/LocalizedInputs';
import type { Organization, Page, Sector, Session } from '../types';
import './public-event-registration.css';

type Publication = ShowcaseEvent & ShowcasePage;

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
    organization_code?: string;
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

type AreaEventDetail = {
  registration: {
    id: string;
    status: 'confirmed' | 'cancelled';
    created_at: string;
  } | null;
};

type IdentifyResponse = {
  mode: 'ldap' | 'password' | 'signup';
  ldapEnabled: boolean;
  passwordLogin: boolean;
};

const shortDayMonthYear = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const shortDay = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
});

function formatBannerDates(event: Publication): string {
  const days =
    event.day_schedule && event.day_schedule.length > 0
      ? event.day_schedule.map((d) => new Date(d.startsAt))
      : [
          new Date(event.starts_at),
          ...(event.additional_days ?? []).map((iso) => new Date(`${iso}T12:00:00-03:00`)),
        ];
  if (days.length <= 1) return shortDayMonthYear.format(days[0]);
  const first = days[0];
  const last = days[days.length - 1];
  if (
    first.getMonth() === last.getMonth() &&
    first.getFullYear() === last.getFullYear()
  ) {
    return `${shortDay.format(first)} a ${shortDayMonthYear.format(last)}`;
  }
  return `${shortDayMonthYear.format(first)} a ${shortDayMonthYear.format(last)}`;
}

export default function PublicEventRegistration({ slug }: { slug: string }) {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',
  );

  // Page & session data
  const [event, setEvent] = useState<Publication | null>(null);
  const [pageError, setPageError] = useState('');
  const [loadingPage, setLoadingPage] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profileData, setProfileData] = useState<MyProfileResponse | null>(null);
  const [registration, setRegistration] = useState<AreaEventDetail['registration']>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // Step 1: Smart Lookup & Authentication state
  const [identifier, setIdentifier] = useState('');
  const [lookupMode, setLookupMode] = useState<'idle' | 'ldap' | 'password' | 'signup'>('idle');
  const [authPass, setAuthPass] = useState('');
  const [showAuthPass, setShowAuthPass] = useState(false);
  const [devPersonId, setDevPersonId] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');

  // Public 1st-time signup password (when lookupMode === 'signup')
  const [signupPassword, setSignupPassword] = useState('');
  const [signupPasswordConfirm, setSignupPasswordConfirm] = useState('');
  const [showSignupPass, setShowSignupPass] = useState(false);

  // Step 2: Profile confirmation & update state
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [sectorId, setSectorId] = useState('');
  const [sectorName, setSectorName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');

  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [sectorsLoading, setSectorsLoading] = useState(false);

  // Final confirmation modal
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [step2Error, setStep2Error] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);
  const requestKeyRef = useRef<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3600);
  }

  useEffect(() => {
    const saved = localStorage.getItem('prgd-theme');
    if (saved) {
      document.documentElement.dataset.theme = saved;
      setDark(saved === 'dark');
    }
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    const value = next ? 'dark' : 'light';
    document.documentElement.dataset.theme = value;
    localStorage.setItem('prgd-theme', value);
  }

  function applyLoadedProfile(data: MyProfileResponse) {
    setProfileData(data);
    if (data.profile) {
      setFullName(data.profile.full_name || data.name);
      setWorkEmail(data.profile.work_email || '');
      setPhone(data.profile.phone || '');
      setOrganizationId(data.profile.organization_id || '');
      setOrganizationName(data.profile.organization_name || '');
      setSectorId(data.profile.sector_id || '');
      setSectorName(data.profile.sector_name || '');
      setJobTitle(data.profile.job_title || '');
      setRegistrationNumber(data.profile.registration_number || '');
      setEditing(false);
    } else {
      setFullName(data.name || '');
      setWorkEmail(data.institutionalEmail || data.firstAccess?.email || data.googleEmail || '');
      setPhone(data.firstAccess?.phone || '');
      setOrganizationId('');
      setOrganizationName('');
      setSectorId('');
      setSectorName('');
      setJobTitle('');
      setRegistrationNumber(data.firstAccess?.registration_number || '');
      setEditing(true);
    }
  }

  async function refreshSessionAndProfile(eventId?: string) {
    setProfileLoading(true);
    try {
      const s = await api<Session>('/api/session');
      setSession(s);
      setCsrf(s.csrfToken);
      if (s.developmentUsers?.length && !devPersonId) {
        setDevPersonId(s.developmentUsers[0].id);
      }
      if (s.authenticated) {
        const [myData, orgPage, regRes] = await Promise.all([
          api<MyProfileResponse>('/api/meu-cadastro'),
          api<Page<Organization>>('/api/meu-cadastro/orgaos?limit=100').catch(() => ({
            items: [],
            nextOffset: null,
          })),
          eventId
            ? api<AreaEventDetail>('/api/area-eventos/' + eventId).catch(() => ({
                registration: null,
              }))
            : Promise.resolve({ registration: null }),
        ]);
        setOrgs(orgPage.items);
        setRegistration(regRes.registration);
        applyLoadedProfile(myData);
      } else {
        setProfileData(null);
        setRegistration(null);
        setEditing(false);
        const orgPage = await api<Page<Organization>>('/api/divulgacao/orgaos').catch(() => ({
          items: [],
          nextOffset: null,
        }));
        setOrgs(orgPage.items);
      }
    } catch {
      // Falha silenciosa em carregamento secundário será exibida no estado apropriado
    } finally {
      setProfileLoading(false);
    }
  }

  useEffect(() => {
    if (!/^[a-z0-9][a-z0-9-]{0,71}$/.test(slug)) {
      setPageError('Página do evento indisponível.');
      setLoadingPage(false);
      return;
    }
    let active = true;
    setLoadingPage(true);
    api<Publication>('/api/divulgacao/eventos/' + slug)
      .then(async (pub) => {
        if (!active) return;
        setEvent(pub);
        document.title = `Inscrição · ${pub.title} · PRGD`;
        await refreshSessionAndProfile(pub.id);
      })
      .catch((err: Error) => {
        if (active) setPageError(err.message);
      })
      .finally(() => {
        if (active) setLoadingPage(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!organizationId) {
      setSectors([]);
      return;
    }
    if (!session?.authenticated && lookupMode !== 'signup') {
      setSectors([]);
      return;
    }
    let active = true;
    setSectorsLoading(true);
    const endpoint = session?.authenticated
      ? `/api/meu-cadastro/setores?organizationId=${encodeURIComponent(organizationId)}&limit=100`
      : `/api/divulgacao/setores?organizationId=${encodeURIComponent(organizationId)}`;
    api<Page<Sector>>(endpoint)
      .then((res) => {
        if (!active) return;
        setSectors(res.items);
      })
      .catch(() => active && setSectors([]))
      .finally(() => active && setSectorsLoading(false));
    return () => {
      active = false;
    };
  }, [session?.authenticated, lookupMode, organizationId]);

  async function handleLookupSubmit(e: FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    const raw = identifier.trim();
    if (raw.length < 2) {
      setAuthError('Informe seu e-mail ou login institucional.');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    setAuthInfo('');
    setAuthPass('');
    try {
      const res = await api<IdentifyResponse>('/auth/identificar', { identifier: raw });
      setSession((prev) =>
        prev ? { ...prev, ldapEnabled: res.ldapEnabled, passwordLogin: res.passwordLogin } : prev,
      );
      setLookupMode(res.mode);
      if (res.mode === 'signup') {
        if (!res.passwordLogin) {
          setAuthError('O cadastro de conta padrão está indisponível no momento.');
          return;
        }
        if (raw.includes('@') && !workEmail.trim()) {
          setWorkEmail(raw.toLowerCase());
        }
        setEditing(true);
        setSignupPassword('');
        setSignupPasswordConfirm('');
      }
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    if (authBusy || (lookupMode !== 'ldap' && lookupMode !== 'password')) return;
    if (lookupMode === 'ldap' && !session?.ldapEnabled) return;
    if (!authPass) {
      setAuthError('Informe sua senha.');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    setAuthInfo('');
    try {
      if (lookupMode === 'ldap') {
        await api('/auth/ldap', { username: identifier.trim(), password: authPass, reauth: false });
      } else {
        await api('/auth/senha', {
          email: identifier.trim().toLowerCase(),
          password: authPass,
          reauth: false,
        });
      }
      setAuthPass('');
      setLookupMode('idle');
      await refreshSessionAndProfile(event?.id);
      showToast('Credenciais validadas com sucesso');
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleForgotShortcut() {
    const clean = identifier.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setAuthError('Informe um e-mail válido no campo acima para solicitar a redefinição.');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await api<{ message?: string }>('/auth/esqueci-senha', { email: clean });
      const msg =
        res.message || 'Se o e-mail estiver cadastrado, enviaremos o link de redefinição.';
      setAuthInfo(msg);
      showToast('Link de redefinição enviado para seu e-mail');
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handlePublicSignupSubmit(e: FormEvent) {
    e.preventDefault();
    if (authBusy || !event) return;
    setStep2Error('');
    const cleanEmail = workEmail.trim().toLowerCase();
    if (fullName.trim().length < 3) {
      setStep2Error('Informe seu nome completo (mínimo 3 caracteres).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setStep2Error('Informe um e-mail válido.');
      return;
    }
    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 11) {
      setStep2Error('Informe um telefone/WhatsApp válido com DDD (10 ou 11 dígitos).');
      return;
    }
    if (!organizationId || !sectorId) {
      setStep2Error('Selecione seu órgão e setor de atuação.');
      return;
    }
    if (signupPassword.length < 12 || /^\d+$/.test(signupPassword)) {
      setStep2Error('A senha deve ter pelo menos 12 caracteres e incluir letras ou símbolos.');
      return;
    }
    if (signupPassword !== signupPasswordConfirm) {
      setStep2Error('As senhas digitadas não conferem.');
      return;
    }
    setAuthBusy(true);
    try {
      const signup = await api<{ ok: boolean; csrfToken?: string }>('/auth/cadastro-publico', {
        name: fullName.trim(),
        email: cleanEmail,
        phone: formatPhone(phoneDigits),
        password: signupPassword,
        organizationId,
        sectorId,
        jobTitle: jobTitle.trim(),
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
      showToast('Inscrição confirmada!');
      window.location.href = `/inscricoes/${created.id}/comprovante`;
    } catch (err) {
      setStep2Error((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleDevLogin() {
    if (!devPersonId || authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      await api('/auth/development', { personId: devPersonId });
      await refreshSessionAndProfile(event?.id);
      showToast('Sessão de desenvolvimento iniciada');
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    setStep2Error('');
    try {
      await api('/auth/logout', {});
      requestKeyRef.current = null;
      await refreshSessionAndProfile(event?.id);
      showToast('Sessão encerrada. Faça login com outra conta se desejar.');
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  function handleEnableEdit() {
    setStep2Error('');
    setEditing(true);
    showToast('Campos liberados para atualização');
  }

  function handleCancelEdit() {
    setStep2Error('');
    if (profileData) applyLoadedProfile(profileData);
  }

  function handleOpenConfirm(e: FormEvent) {
    e.preventDefault();
    setStep2Error('');
    if (!event || !session?.authenticated) return;
    if (event.registration_state !== 'open') {
      setStep2Error('As inscrições para este evento não estão abertas no momento.');
      return;
    }
    if (fullName.trim().length < 3) {
      setStep2Error('Informe seu nome completo (mínimo 3 caracteres).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail.trim())) {
      setStep2Error('Informe um e-mail institucional válido.');
      return;
    }
    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 11) {
      setStep2Error('Informe um telefone/WhatsApp válido com DDD (10 ou 11 dígitos).');
      return;
    }
    if (!organizationId || !sectorId) {
      setStep2Error('Selecione seu órgão/secretaria e seu setor de atuação.');
      return;
    }
    setConfirmOpen(true);
  }

  async function completeRegistration() {
    if (!event || !session?.authenticated || submitBusy) return;
    setSubmitBusy(true);
    setStep2Error('');
    try {
      const hasSavedProfile = Boolean(profileData?.profile);
      const profileChanged =
        !hasSavedProfile ||
        editing ||
        fullName.trim() !== (profileData?.profile?.full_name ?? '') ||
        workEmail.trim().toLowerCase() !== (profileData?.profile?.work_email ?? '').toLowerCase() ||
        phone.replace(/\D/g, '') !== (profileData?.profile?.phone ?? '').replace(/\D/g, '') ||
        organizationId !== (profileData?.profile?.organization_id ?? '') ||
        sectorId !== (profileData?.profile?.sector_id ?? '') ||
        jobTitle.trim() !== (profileData?.profile?.job_title ?? '');

      if (profileChanged) {
        await api('/api/meu-cadastro/salvar', {
          name: fullName.trim(),
          phone: formatPhone(phone.replace(/\D/g, '')),
          workEmail: workEmail.trim().toLowerCase(),
          registrationNumber: registrationNumber.trim(),
          jobTitle: jobTitle.trim(),
          organizationId,
          sectorId,
        });
      }

      if (!requestKeyRef.current) requestKeyRef.current = crypto.randomUUID();
      const created = await api<{ id: string; status: 'confirmed' }>(
        `/api/area-eventos/${event.id}/inscricao`,
        { requestKey: requestKeyRef.current },
      );
      requestKeyRef.current = null;
      setConfirmOpen(false);
      setRegistration({
        id: created.id,
        status: created.status,
        created_at: new Date().toISOString(),
      });
      await refreshSessionAndProfile(event.id);
      showToast('Inscrição confirmada e perfil salvo no PRGD!');
    } catch (err) {
      setConfirmOpen(false);
      setStep2Error((err as Error).message);
    } finally {
      setSubmitBusy(false);
    }
  }

  if (loadingPage) {
    return (
      <main className="v4-reg-fallback-page">
        <p className="v4-reg-loading" role="status">
          Carregando inscrição do evento…
        </p>
      </main>
    );
  }

  if (!event || pageError) {
    return (
      <main className="v4-reg-fallback-page">
        <div className="v4-reg-fallback-card">
          <span className="material-symbols-outlined v4-reg-fallback-icon" aria-hidden="true">
            event_busy
          </span>
          <h1>{pageError || 'Página do evento indisponível.'}</h1>
          <p>Verifique se o link foi digitado corretamente ou se o evento ainda está disponível.</p>
          <a href="/" className="v4-reg-btn-primary is-full">
            <span>Ir para o PRGD</span>
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_forward
            </span>
          </a>
        </div>
      </main>
    );
  }

  const isAuthenticated = Boolean(session?.authenticated);
  const isReturning = Boolean(profileData?.profile);
  const isConfirmed = registration?.status === 'confirmed';
  const isLdapIdentity =
    profileData?.identityIssuer &&
    !['urn:prgd:password', 'urn:prgd:development'].includes(profileData.identityIssuer);
  const fieldsLocked = isReturning && !editing;
  const eventOpenForReg = event.registration_state === 'open';
  const eventStateMessage =
    event.registration_state === 'full'
      ? 'Todas as vagas disponíveis para este evento já foram preenchidas.'
      : event.registration_state === 'upcoming'
        ? 'As inscrições para este evento ainda não foram abertas.'
        : event.registration_state === 'closed'
          ? 'O período de inscrições para este evento já foi encerrado.'
          : '';

  const submitLabel = !isReturning
    ? 'Salvar perfil e confirmar inscrição'
    : editing
      ? 'Confirmar atualização e concluir inscrição'
      : 'Sim, estão corretas — Confirmar inscrição';

  return (
    <div className="v4-reg-shell">
      {/* Institutional Public Top Bar */}
      <header className="v4-reg-topbar">
        <div className="v4-reg-topbar-inner">
          <div className="v4-reg-brand-row">
            <div className="v4-reg-gov-chip">
              <span className="v4-reg-gov-dot" aria-hidden="true" />
              <span>Governo de Pernambuco</span>
            </div>
            <span className="v4-reg-vsep" aria-hidden="true" />
            <a href="/" className="v4-reg-prgd-link">
              <span className="v4-reg-grgd-mini">
                <img src={grgdLogo} alt="" aria-hidden="true" />
              </span>
              <strong className="v4-reg-prgd-code">PRGD</strong>
            </a>
          </div>

          <div className="v4-reg-top-right">
            <button
              type="button"
              className="v4-reg-theme-btn"
              onClick={toggleTheme}
              aria-label="Alternar tema claro e escuro"
              title="Alternar tema"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {dark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
            <a href={`/eventos/${slug}`} className="v4-reg-back-link">
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_back
              </span>
              <span>Voltar para página do evento</span>
            </a>
          </div>
        </div>
      </header>

      <main className="v4-reg-main">
        {/* Event Context Banner (#071A3F) */}
        <section className="v4-reg-banner">
          <div className="v4-reg-banner-copy">
            <span className="v4-reg-banner-pill">
              Inscrição em evento · LDAP/SOGO ou Cadastro PRGD
            </span>
            <h1 className="v4-reg-banner-title">{event.title}</h1>
            <p className="v4-reg-banner-sub">
              {formatBannerDates(event)}
              {event.location ? ` · ${event.location}` : ''}
            </p>
          </div>

          <div className="v4-reg-banner-status">
            {isConfirmed ? (
              <div className="v4-reg-banner-confirmed">
                <span className="v4-reg-status-pill is-success">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    check_circle
                  </span>
                  <span>Inscrição confirmada</span>
                </span>
                <a
                  href={`/inscricoes/${registration.id}/comprovante`}
                  className="v4-reg-banner-btn"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    qr_code_2
                  </span>
                  <span>Ver comprovante</span>
                </a>
              </div>
            ) : isAuthenticated && session?.person ? (
              <div className="v4-reg-banner-user">
                <span className="v4-reg-banner-user-label">Conectado como</span>
                <div className="v4-reg-banner-user-row">
                  <strong>{session.person.name}</strong>
                  <button
                    type="button"
                    className="v4-reg-banner-switch"
                    disabled={authBusy}
                    onClick={() => void handleLogout()}
                  >
                    Trocar conta
                  </button>
                </div>
              </div>
            ) : (
              <div className="v4-reg-banner-step-pill">
                <span className="material-symbols-outlined" aria-hidden="true">
                  verified_user
                </span>
                <span>2 etapas · Login e confirmação</span>
              </div>
            )}
          </div>
        </section>

        {/* Two-Step Flow Side by Side (5 cols + 7 cols) */}
        <section className="v4-reg-grid">
          {/* Step 1: Identificação & Autenticação (5 cols) */}
          <article className="v4-reg-card v4-reg-col-step1">
            <div className="v4-reg-card-head">
              <div className="v4-reg-step-title">
                <span className="v4-reg-step-num">1</span>
                <h2>Identificação</h2>
              </div>
              <span
                className={`v4-reg-pill ${
                  isAuthenticated
                    ? 'is-auth'
                    : lookupMode === 'ldap'
                      ? 'is-auth'
                      : lookupMode === 'password'
                        ? 'is-first'
                        : 'is-pending'
                }`}
              >
                {isAuthenticated
                  ? 'Autenticado'
                  : lookupMode === 'ldap'
                    ? 'Encontrado no LDAP/SOGO'
                    : lookupMode === 'password'
                      ? 'Conta PRGD encontrada'
                      : lookupMode === 'signup'
                        ? 'Novo cadastro'
                        : 'Consulta automática'}
              </span>
            </div>

            <p className="v4-reg-card-desc">
              Digite seu e-mail ou login. O sistema consulta automaticamente o{' '}
              <strong>LDAP/SOGO</strong> e a <strong>base do PRGD</strong> para pedir sua senha ou
              liberar o primeiro cadastro.
            </p>

            {isAuthenticated && session?.person ? (
              <div className="v4-reg-auth-done">
                <div className="v4-reg-auth-done-row">
                  <span className="v4-reg-auth-icon" aria-hidden="true">
                    <span className="material-symbols-outlined">verified_user</span>
                  </span>
                  <div className="v4-reg-auth-done-copy">
                    <strong>{session.person.name}</strong>
                    <span>
                      {profileData?.institutionalEmail ||
                        profileData?.profile?.work_email ||
                        profileData?.firstAccess?.email ||
                        'Sessão institucional ativa'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="v4-reg-btn-outline"
                  disabled={authBusy}
                  onClick={() => void handleLogout()}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    logout
                  </span>
                  <span>Sair e usar outra conta</span>
                </button>
              </div>
            ) : (
              <>
                <ErrorNotice message={authError} />
                {authInfo && (
                  <div className="v4-reg-info-notice" role="status">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      mark_email_read
                    </span>
                    <span>{authInfo}</span>
                  </div>
                )}

                <form onSubmit={handleLookupSubmit} className="v4-reg-form">
                  <div className="v4-reg-field">
                    <label htmlFor="reg-lookup-user">E-mail ou login institucional</label>
                    <div className="v4-per-lookup-row">
                      <input
                        id="reg-lookup-user"
                        type="text"
                        required
                        autoComplete="username"
                        disabled={authBusy}
                        value={identifier}
                        onChange={(e) => {
                          setIdentifier(e.target.value);
                          if (lookupMode !== 'idle') {
                            setLookupMode('idle');
                            setAuthPass('');
                            setAuthError('');
                            setAuthInfo('');
                          }
                        }}
                        placeholder="nome.sobrenome@orgao.pe.gov.br"
                        className="v4-reg-input"
                      />
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="v4-reg-btn-tonal"
                      >
                        {authBusy && lookupMode === 'idle' ? 'Buscando…' : 'Consultar'}
                      </button>
                    </div>
                  </div>
                </form>

                {(lookupMode === 'ldap' || lookupMode === 'password') && (
                  <form onSubmit={handleAuthSubmit} className="v4-reg-form v4-per-auth-divider">
                    {lookupMode === 'ldap' && !session?.ldapEnabled && (
                      <div className="v4-reg-info-notice" role="status">
                        <span className="material-symbols-outlined" aria-hidden="true">
                          info
                        </span>
                        <span>
                          A integração LDAP/SOGO ainda não está ativada neste ambiente.
                        </span>
                      </div>
                    )}

                    <div className="v4-reg-field">
                      <div className="v4-per-pass-label-row">
                        <label htmlFor="reg-auth-pass">
                          {lookupMode === 'ldap' ? 'Senha LDAP/SOGO' : 'Senha da conta PRGD'}
                        </label>
                        {lookupMode === 'password' && (
                          <button
                            type="button"
                            className="v4-per-forgot-btn"
                            disabled={authBusy}
                            onClick={() => void handleForgotShortcut()}
                          >
                            Esqueci minha senha
                          </button>
                        )}
                      </div>
                      <div className="v4-reg-pass-wrap">
                        <input
                          id="reg-auth-pass"
                          type={showAuthPass ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          disabled={(lookupMode === 'ldap' && !session?.ldapEnabled) || authBusy}
                          value={authPass}
                          onChange={(e) => setAuthPass(e.target.value)}
                          placeholder="Digite sua senha"
                          className="v4-reg-input"
                        />
                        <button
                          type="button"
                          className="v4-reg-pass-eye"
                          aria-label={showAuthPass ? 'Ocultar senha' : 'Mostrar senha'}
                          onClick={() => setShowAuthPass((v) => !v)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            {showAuthPass ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={(lookupMode === 'ldap' && !session?.ldapEnabled) || authBusy}
                      className="v4-reg-btn-primary is-full"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        lock_open
                      </span>
                      <span>
                        {authBusy
                          ? 'Validando…'
                          : lookupMode === 'ldap'
                            ? 'Validar credenciais LDAP/SOGO'
                            : 'Validar credenciais PRGD'}
                      </span>
                    </button>
                  </form>
                )}

                {lookupMode === 'signup' && (
                  <div className="v4-per-signup-hint" role="status">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      person_add
                    </span>
                    <p>
                      E-mail não localizado no LDAP/SOGO nem na base do PRGD. Preencha seus dados e
                      crie uma senha ao lado para se cadastrar e concluir a inscrição.
                    </p>
                  </div>
                )}

                {session?.authMode === 'development' &&
                  session.developmentUsers &&
                  session.developmentUsers.length > 0 && (
                    <div className="v4-reg-dev-box">
                      <span className="v4-reg-dev-title">
                        Ambiente local · Entrar como conta cadastrada
                      </span>
                      <div className="v4-reg-dev-row">
                        <div className="v4-reg-select-wrap">
                          <select
                            aria-label="Selecionar usuário de teste local"
                            className="v4-reg-select"
                            value={devPersonId}
                            disabled={authBusy}
                            onChange={(e) => setDevPersonId(e.target.value)}
                          >
                            {session.developmentUsers.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.full_name}
                              </option>
                            ))}
                          </select>
                          <span
                            className="material-symbols-outlined v4-reg-select-caret"
                            aria-hidden="true"
                          >
                            expand_more
                          </span>
                        </div>
                        <button
                          type="button"
                          className="v4-reg-btn-tonal"
                          disabled={authBusy || !devPersonId}
                          onClick={() => void handleDevLogin()}
                        >
                          Entrar
                        </button>
                      </div>
                    </div>
                  )}
              </>
            )}
          </article>

          {/* Step 2: Confirm, Update or Complete New Signup (7 cols) */}
          <article className="v4-reg-card v4-reg-col-step2">
            <div className="v4-reg-card-head">
              <div className="v4-reg-step-title">
                <span
                  className={`v4-reg-step-num${
                    !isAuthenticated && lookupMode !== 'signup' ? ' is-muted' : ''
                  }`}
                >
                  2
                </span>
                <h2>
                  {!isAuthenticated && lookupMode === 'signup'
                    ? 'Complete seu cadastro'
                    : 'Suas informações estão corretas?'}
                </h2>
              </div>
              <span
                className={`v4-reg-pill ${
                  isConfirmed
                    ? 'is-success'
                    : !isAuthenticated && lookupMode !== 'signup'
                      ? 'is-pending'
                      : !isAuthenticated && lookupMode === 'signup'
                        ? 'is-first'
                        : isReturning
                          ? 'is-auth'
                          : 'is-first'
                }`}
              >
                {isConfirmed
                  ? 'Inscrição confirmada'
                  : !isAuthenticated && lookupMode === 'signup'
                    ? '1º cadastro PRGD'
                    : !isAuthenticated
                      ? 'Etapa bloqueada'
                      : isReturning
                        ? 'Perfil salvo no PRGD'
                        : '1º acesso · Completar cadastro'}
              </span>
            </div>

            {!isAuthenticated && lookupMode === 'signup' ? (
              <>
                {!eventOpenForReg && (
                  <div className="v4-reg-warn-banner" role="status">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      event_busy
                    </span>
                    <span>{eventStateMessage}</span>
                  </div>
                )}

                <ErrorNotice message={step2Error} />

                <form onSubmit={(e) => void handlePublicSignupSubmit(e)} className="v4-reg-form">
                  <div className="v4-reg-fields-grid">
                    <div className="v4-reg-field is-span2">
                      <label htmlFor="su-name">Nome completo</label>
                      <input
                        id="su-name"
                        type="text"
                        required
                        minLength={3}
                        maxLength={150}
                        disabled={authBusy}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Seu nome completo"
                        className="v4-reg-input"
                      />
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="su-email">E-mail</label>
                      <input
                        id="su-email"
                        type="email"
                        required
                        maxLength={200}
                        disabled={authBusy}
                        value={workEmail}
                        onChange={(e) => setWorkEmail(e.target.value)}
                        placeholder="nome@orgao.pe.gov.br"
                        className="v4-reg-input"
                      />
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="su-phone">Telefone / WhatsApp</label>
                      <PhoneInput
                        id="su-phone"
                        required
                        disabled={authBusy}
                        value={phone}
                        onValueChange={setPhone}
                        placeholder="(81) 99999-0000"
                        className="v4-reg-input is-mono"
                      />
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="su-org">Órgão / Instituição</label>
                      <div className="v4-reg-select-wrap">
                        <select
                          id="su-org"
                          required
                          disabled={authBusy}
                          value={organizationId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setOrganizationId(nextId);
                            const found = orgs.find((o) => o.id === nextId);
                            setOrganizationName(found ? found.name : '');
                            setSectorId('');
                            setSectorName('');
                          }}
                          className="v4-reg-select"
                        >
                          <option value="">Selecione seu órgão...</option>
                          {orgs.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.code ? `${o.code} — ${o.name}` : o.name}
                            </option>
                          ))}
                        </select>
                        <span
                          className="material-symbols-outlined v4-reg-select-caret"
                          aria-hidden="true"
                        >
                          expand_more
                        </span>
                      </div>
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="su-sector">Setor de atuação</label>
                      <div className="v4-reg-select-wrap">
                        <select
                          id="su-sector"
                          required
                          disabled={!organizationId || sectorsLoading || authBusy}
                          value={sectorId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setSectorId(nextId);
                            const found = sectors.find((s) => s.id === nextId);
                            setSectorName(found ? found.name : '');
                          }}
                          className="v4-reg-select"
                        >
                          <option value="">
                            {!organizationId
                              ? 'Selecione o órgão primeiro'
                              : sectorsLoading
                                ? 'Carregando setores…'
                                : 'Selecione seu setor...'}
                          </option>
                          {sectors.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <span
                          className="material-symbols-outlined v4-reg-select-caret"
                          aria-hidden="true"
                        >
                          expand_more
                        </span>
                      </div>
                    </div>

                    <div className="v4-reg-field is-span2">
                      <label htmlFor="su-role">Cargo / Função</label>
                      <input
                        id="su-role"
                        type="text"
                        maxLength={120}
                        disabled={authBusy}
                        value={jobTitle}
                        onChange={(e) => setJobTitle(e.target.value)}
                        placeholder="Ex.: Analista de TIC, Gestor(a) de Governança..."
                        className="v4-reg-input"
                      />
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="su-pass">Criar senha de acesso PRGD</label>
                      <div className="v4-reg-pass-wrap">
                        <input
                          id="su-pass"
                          type={showSignupPass ? 'text' : 'password'}
                          required
                          minLength={12}
                          maxLength={128}
                          disabled={authBusy}
                          value={signupPassword}
                          onChange={(e) => setSignupPassword(e.target.value)}
                          placeholder="Mínimo 12 caracteres"
                          className="v4-reg-input"
                        />
                        <button
                          type="button"
                          className="v4-reg-pass-eye"
                          aria-label={showSignupPass ? 'Ocultar senha' : 'Mostrar senha'}
                          onClick={() => setShowSignupPass((v) => !v)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            {showSignupPass ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="su-pass-confirm">Confirmar senha</label>
                      <input
                        id="su-pass-confirm"
                        type={showSignupPass ? 'text' : 'password'}
                        required
                        minLength={12}
                        maxLength={128}
                        disabled={authBusy}
                        value={signupPasswordConfirm}
                        onChange={(e) => setSignupPasswordConfirm(e.target.value)}
                        placeholder="Repita a senha"
                        className="v4-reg-input"
                      />
                    </div>
                  </div>

                  <div className="v4-reg-form-foot">
                    <span />
                    <button
                      type="submit"
                      disabled={authBusy || !eventOpenForReg}
                      className="v4-reg-btn-primary"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        how_to_reg
                      </span>
                      <span>
                        {authBusy ? 'Cadastrando…' : 'Cadastrar e confirmar inscrição'}
                      </span>
                    </button>
                  </div>
                </form>
              </>
            ) : !isAuthenticated ? (
              <div className="v4-reg-locked-box">
                <span className="material-symbols-outlined" aria-hidden="true">
                  lock
                </span>
                <strong>Identificação necessária</strong>
                <p>
                  Consulte seu e-mail ou login na etapa 1 ao lado para autenticar ou liberar seu
                  primeiro cadastro neste evento.
                </p>
              </div>
            ) : profileLoading ? (
              <div className="v4-reg-locked-box" role="status">
                <span className="material-symbols-outlined" aria-hidden="true">
                  hourglass_top
                </span>
                <strong>Carregando seu perfil…</strong>
              </div>
            ) : isConfirmed ? (
              <div className="v4-reg-confirmed-panel">
                <div className="v4-reg-success-banner">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    check_circle
                  </span>
                  <div>
                    <strong>Sua vaga está confirmada!</strong>
                    <p>
                      Seus dados foram registrados com sucesso para <strong>{event.title}</strong>.
                      Apresente o comprovante com QR Code no credenciamento do evento.
                    </p>
                  </div>
                </div>

                <dl className="v4-reg-summary-grid">
                  <div>
                    <dt>Participante</dt>
                    <dd>{fullName || session?.person?.name}</dd>
                  </div>
                  <div>
                    <dt>E-mail institucional</dt>
                    <dd>{workEmail || '—'}</dd>
                  </div>
                  <div>
                    <dt>Telefone / WhatsApp</dt>
                    <dd className="is-mono">{phone ? formatPhone(phone) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Órgão / Setor</dt>
                    <dd>
                      {[organizationName, sectorName].filter(Boolean).join(' · ') || '—'}
                    </dd>
                  </div>
                  {jobTitle && (
                    <div>
                      <dt>Cargo / Função</dt>
                      <dd>{jobTitle}</dd>
                    </div>
                  )}
                </dl>

                <div className="v4-reg-confirmed-actions">
                  <a
                    href={`/inscricoes/${registration.id}/comprovante`}
                    className="v4-reg-btn-primary"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      qr_code_2
                    </span>
                    <span>Abrir comprovante e QR Code</span>
                  </a>
                  <a href={`/?evento=${event.id}`} className="v4-reg-btn-outline">
                    <span>Ir para Minhas inscrições</span>
                  </a>
                  <a href={`/eventos/${slug}`} className="v4-reg-btn-outline">
                    <span>Voltar ao evento</span>
                  </a>
                </div>
              </div>
            ) : (
              <>
                <div className="v4-reg-source-banner">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    verified_user
                  </span>
                  <p>
                    {isReturning
                      ? 'Autenticação confirmada! Recuperamos suas informações já armazenadas no PRGD. Confira abaixo antes de concluir sua inscrição.'
                      : 'Primeiro acesso detectado! Complete seus dados cadastrais abaixo (incluindo telefone, órgão e setor) para salvar no PRGD e confirmar sua inscrição.'}
                  </p>
                </div>

                {!eventOpenForReg && (
                  <div className="v4-reg-warn-banner" role="status">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      event_busy
                    </span>
                    <span>{eventStateMessage}</span>
                  </div>
                )}

                <ErrorNotice message={step2Error} />

                <form onSubmit={handleOpenConfirm} className="v4-reg-form">
                  <div className="v4-reg-fields-grid">
                    <div className="v4-reg-field is-span2">
                      <label htmlFor="cp-name">Nome completo</label>
                      <input
                        id="cp-name"
                        type="text"
                        required
                        minLength={3}
                        maxLength={150}
                        readOnly={fieldsLocked}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Seu nome completo"
                        className={`v4-reg-input${fieldsLocked ? ' is-readonly' : ''}`}
                      />
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="cp-email">E-mail institucional</label>
                      <input
                        id="cp-email"
                        type="email"
                        required
                        maxLength={200}
                        readOnly={fieldsLocked}
                        value={workEmail}
                        onChange={(e) => setWorkEmail(e.target.value)}
                        placeholder="nome@orgao.pe.gov.br"
                        className={`v4-reg-input${fieldsLocked ? ' is-readonly' : ''}`}
                      />
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="cp-phone">Telefone / WhatsApp</label>
                      <PhoneInput
                        id="cp-phone"
                        required
                        readOnly={fieldsLocked}
                        value={phone}
                        onValueChange={setPhone}
                        placeholder="(81) 99999-0000"
                        className={`v4-reg-input is-mono${fieldsLocked ? ' is-readonly' : ''}`}
                      />
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="cp-org">Órgão / Secretaria</label>
                      {fieldsLocked ? (
                        <input
                          id="cp-org"
                          type="text"
                          readOnly
                          value={organizationName}
                          className="v4-reg-input is-readonly"
                        />
                      ) : (
                        <div className="v4-reg-select-wrap">
                          <select
                            id="cp-org"
                            required
                            value={organizationId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setOrganizationId(nextId);
                              const found = orgs.find((o) => o.id === nextId);
                              setOrganizationName(found ? found.name : '');
                              setSectorId('');
                              setSectorName('');
                            }}
                            className="v4-reg-select"
                          >
                            <option value="">Selecione seu órgão...</option>
                            {orgs.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.code ? `${o.code} — ${o.name}` : o.name}
                              </option>
                            ))}
                          </select>
                          <span
                            className="material-symbols-outlined v4-reg-select-caret"
                            aria-hidden="true"
                          >
                            expand_more
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="v4-reg-field">
                      <label htmlFor="cp-sector">Setor de atuação</label>
                      {fieldsLocked ? (
                        <input
                          id="cp-sector"
                          type="text"
                          readOnly
                          value={sectorName}
                          className="v4-reg-input is-readonly"
                        />
                      ) : (
                        <div className="v4-reg-select-wrap">
                          <select
                            id="cp-sector"
                            required
                            disabled={!organizationId || sectorsLoading}
                            value={sectorId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSectorId(nextId);
                              const found = sectors.find((s) => s.id === nextId);
                              setSectorName(found ? found.name : '');
                            }}
                            className="v4-reg-select"
                          >
                            <option value="">
                              {!organizationId
                                ? 'Selecione o órgão primeiro'
                                : sectorsLoading
                                  ? 'Carregando setores…'
                                  : 'Selecione seu setor...'}
                            </option>
                            {sectors.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                          <span
                            className="material-symbols-outlined v4-reg-select-caret"
                            aria-hidden="true"
                          >
                            expand_more
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="v4-reg-field is-span2">
                      <label htmlFor="cp-role">Cargo / Função</label>
                      <input
                        id="cp-role"
                        type="text"
                        maxLength={120}
                        readOnly={fieldsLocked}
                        value={jobTitle}
                        onChange={(e) => setJobTitle(e.target.value)}
                        placeholder="Ex.: Analista de TIC, Gestor(a) de Governança..."
                        className={`v4-reg-input${fieldsLocked ? ' is-readonly' : ''}`}
                      />
                    </div>
                  </div>

                  <div className="v4-reg-form-foot">
                    <div>
                      {isReturning && !editing && (
                        <button
                          type="button"
                          className="v4-reg-btn-outline"
                          onClick={handleEnableEdit}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            edit
                          </span>
                          <span>Atualizar informações</span>
                        </button>
                      )}
                      {isReturning && editing && (
                        <button
                          type="button"
                          className="v4-reg-btn-outline"
                          onClick={handleCancelEdit}
                        >
                          <span>Cancelar edição</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={!eventOpenForReg || submitBusy}
                      className="v4-reg-btn-primary"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        check_circle
                      </span>
                      <span>{submitLabel}</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </article>
        </section>
      </main>

      {/* Final Confirmation Modal */}
      {confirmOpen && (
        <div
          className="v4-reg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fc-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submitBusy) setConfirmOpen(false);
          }}
        >
          <div className="v4-reg-modal-box">
            <div className="v4-reg-modal-head">
              <span className="material-symbols-outlined v4-reg-modal-icon" aria-hidden="true">
                task_alt
              </span>
              <div>
                <h3 id="fc-title">Confirmar inscrição no evento?</h3>
                <p>
                  Seus dados serão salvos e atualizados no seu perfil PRGD e sua vaga será
                  confirmada em <strong>{event.title}</strong>.
                </p>
              </div>
            </div>
            <div className="v4-reg-modal-actions">
              <button
                type="button"
                className="v4-reg-btn-outline"
                disabled={submitBusy}
                onClick={() => setConfirmOpen(false)}
              >
                Revisar
              </button>
              <button
                type="button"
                className="v4-reg-btn-primary"
                disabled={submitBusy}
                onClick={() => void completeRegistration()}
              >
                {submitBusy ? 'Confirmando…' : 'Confirmar e concluir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="v4-reg-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
