import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api } from '../api';
import atiLogo from '../assets/ati-logo.png';
import grgdLogo from '../assets/grgd-logo.png';
import PasswordAccess from '../components/PasswordAccess';
import type { Session } from '../types';
import '../styles/login-stitch.css';

export default function Access({
  session,
  reload,
}: {
  session: Session;
  reload: () => Promise<void>;
}) {
  const initialParams = new URLSearchParams(location.search);
  const initialResetToken = initialParams.get('redefinir-senha')?.trim() ?? '';
  const initialProvisional = initialParams.has('primeiro-acesso');
  const reconfirmParam = initialParams.get('reconfirmar');
  const reconfirmMode: 'password' | 'ldap' | null =
    session.authenticated && reconfirmParam !== null
      ? reconfirmParam === 'ldap'
        ? 'ldap'
        : 'password'
      : null;

  const [resetToken, setResetToken] = useState(initialResetToken);
  const [method, setMethod] = useState<'ldap' | 'password'>(
    initialResetToken || initialProvisional ? 'password' : 'ldap',
  );
  const [passwordSubView, setPasswordSubView] = useState<'login' | 'provisional' | 'forgot' | 'reset'>(
    initialResetToken ? 'reset' : initialProvisional ? 'provisional' : 'login',
  );
  const [dark, setDark] = useState(() => localStorage.getItem('prgd-theme') === 'dark');

  // LDAP form
  const [ldapUsername, setLdapUsername] = useState('');
  const [ldapPassword, setLdapPassword] = useState('');
  const [showLdapPassword, setShowLdapPassword] = useState(false);
  const [ldapBusy, setLdapBusy] = useState(false);
  const [ldapError, setLdapError] = useState('');

  // Development account selector (somente em ambiente local de desenvolvimento/teste)
  const [selectedDevUser, setSelectedDevUser] = useState('');
  const [devBusy, setDevBusy] = useState(false);
  const [devError, setDevError] = useState('');

  // Toast
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  const ldapTab = useRef<HTMLButtonElement>(null);
  const passwordTab = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4000);
  }

  function adjustFont(delta: number) {
    const current = Number(document.documentElement.dataset.font || '100');
    const size = delta === 0 ? 100 : Math.max(90, Math.min(125, current + delta));
    document.documentElement.dataset.font = String(size);
    document.documentElement.style.fontSize = `${size}%`;
  }

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    localStorage.setItem('prgd-theme', next ? 'dark' : 'light');
  }

  function switchMethod(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const next = key === 'Home' || (key !== 'End' && method === 'password') ? 'ldap' : 'password';
    setMethod(next);
    (next === 'ldap' ? ldapTab : passwordTab).current?.focus();
  }

  function clearResetToken() {
    setResetToken('');
    const params = new URLSearchParams(location.search);
    if (params.has('redefinir-senha')) {
      params.delete('redefinir-senha');
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `${location.pathname}?${qs}` : location.pathname);
    }
  }

  async function handleLdapSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session.ldapEnabled || ldapBusy) return;
    const cleanUser = ldapUsername.trim();
    if (!cleanUser || !ldapPassword) {
      setLdapError('Informe seu e-mail ou login LDAP/SOGO e sua senha.');
      return;
    }
    setLdapError('');
    setLdapBusy(true);
    try {
      await api('/auth/ldap', {
        username: cleanUser,
        password: ldapPassword,
        reauth: reconfirmMode === 'ldap',
      });
      if (reconfirmMode === 'ldap') window.history.replaceState(null, '', '/');
      await reload();
    } catch (e) {
      setLdapError((e as Error).message);
    } finally {
      setLdapBusy(false);
    }
  }

  async function handleDevelopmentLogin() {
    if (!selectedDevUser || devBusy) return;
    setDevBusy(true);
    setDevError('');
    try {
      await api('/auth/development', { personId: selectedDevUser });
      await reload();
    } catch (e) {
      setDevError((e as Error).message);
    } finally {
      setDevBusy(false);
    }
  }

  const ldapAvailable = Boolean(session.ldapEnabled);
  const loginErrorParam = new URLSearchParams(location.search).has('loginError');
  const hideOuterAuthChrome =
    !reconfirmMode && method === 'password' && passwordSubView === 'provisional';

  return (
    <div className="stitch-login-shell">
      {/* Top Institutional Bar */}
      <header className="stitch-topbar">
        <div className="stitch-topbar-inner">
          <div className="stitch-topbar-brand">
            <span className="material-symbols-outlined" aria-hidden="true">
              wb_sunny
            </span>
            <span className="stitch-topbar-label">Governo de Pernambuco</span>
          </div>
          <div
            className="stitch-topbar-controls"
            role="group"
            aria-label="Controles de acessibilidade"
          >
            <button
              type="button"
              className="stitch-topbar-btn"
              aria-label="Diminuir fonte"
              onClick={() => adjustFont(-5)}
            >
              -A
            </button>
            <button
              type="button"
              className="stitch-topbar-btn"
              aria-label="Fonte padrão"
              onClick={() => adjustFont(0)}
            >
              A
            </button>
            <button
              type="button"
              className="stitch-topbar-btn"
              aria-label="Aumentar fonte"
              onClick={() => adjustFont(5)}
            >
              A+
            </button>
            <span className="stitch-topbar-divider" aria-hidden="true" />
            <button
              type="button"
              className="stitch-topbar-btn stitch-topbar-btn-icon"
              aria-label="Alternar tema"
              aria-pressed={dark}
              title={dark ? 'Ativar modo claro' : 'Ativar modo noturno'}
              onClick={toggleTheme}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {dark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Centered Auth Workspace */}
      <main className="stitch-login-main">
        {/* GRGD Official Logo (sozinha, sem fundo branco) + Identidade */}
        <div className="stitch-brand-lockup">
          <img
            src={grgdLogo}
            width={322}
            height={216}
            alt="GRGD — Gerência de Relacionamento do Governo Digital"
            className="stitch-grgd-logo"
          />
          <div className="stitch-brand-titles">
            <span className="stitch-brand-code">PRGD</span>
            <span className="stitch-brand-name">
              Plataforma de Relacionamento do Governo Digital
            </span>
            <span className="stitch-brand-agency">
              Agência Estadual de Tecnologia da Informação
            </span>
          </div>
        </div>

        {/* Auth Card */}
        <section
          aria-label={
            hideOuterAuthChrome
              ? 'Primeiro acesso com código provisório'
              : method === 'ldap'
                ? 'Autenticação institucional'
                : 'Autenticação na plataforma'
          }
          className="stitch-auth-card"
        >
          {!hideOuterAuthChrome && (
            <div className="stitch-card-header">
              <span className="stitch-card-accent" aria-hidden="true" />
              <h1 className="stitch-card-title">Acesse sua plataforma</h1>
            </div>
          )}

          {reconfirmMode === 'password' ? (
            <PasswordAccess reload={reload} reconfirm onToast={showToast} />
          ) : reconfirmMode === 'ldap' ? (
            <form className="stitch-form" onSubmit={handleLdapSubmit} noValidate>
              <div className="stitch-panel-header">
                <span className="stitch-panel-title">Confirme seu acesso LDAP/SOGO</span>
                <a className="stitch-link-btn" href="/">
                  Voltar ao PRGD
                </a>
              </div>
              {ldapError && (
                <div className="stitch-alert stitch-alert-error" role="alert">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    error
                  </span>
                  <span>{ldapError}</span>
                </div>
              )}
              <fieldset className="stitch-fieldset" disabled={!ldapAvailable || ldapBusy}>
                <div className="stitch-field">
                  <label htmlFor="ldap-user" className="stitch-label">
                    E-mail ou login LDAP/SOGO
                  </label>
                  <input
                    id="ldap-user"
                    type="text"
                    required
                    autoComplete="username"
                    placeholder="nome.sobrenome@orgao.pe.gov.br"
                    value={ldapUsername}
                    onChange={(e) => setLdapUsername(e.target.value)}
                    className="stitch-input"
                  />
                </div>
                <div className="stitch-field">
                  <label htmlFor="ldap-password" className="stitch-label">
                    Senha
                  </label>
                  <div className="stitch-input-wrap">
                    <input
                      id="ldap-password"
                      type={showLdapPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      placeholder="••••••••"
                      value={ldapPassword}
                      onChange={(e) => setLdapPassword(e.target.value)}
                      className="stitch-input stitch-input-with-right"
                    />
                    <button
                      type="button"
                      className="stitch-pw-toggle"
                      aria-label="Mostrar ou ocultar senha LDAP"
                      aria-pressed={showLdapPassword}
                      onClick={() => setShowLdapPassword((v) => !v)}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        {showLdapPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  className="stitch-btn-primary stitch-btn-full stitch-btn-between"
                  disabled={!ldapAvailable || ldapBusy}
                >
                  <span className="stitch-btn-inner">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      dns
                    </span>
                    <span>{ldapBusy ? 'Confirmando…' : 'Confirmar com LDAP'}</span>
                  </span>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    arrow_forward
                  </span>
                </button>
              </fieldset>
            </form>
          ) : (
            <>
              {/* Mode Switcher (LDAP/SOGO / Padrão) */}
              {!hideOuterAuthChrome && (
                <div className="stitch-tablist" role="tablist" aria-label="Tipo de acesso">
                  <button
                    ref={ldapTab}
                    type="button"
                    role="tab"
                    id="tab-login-ldap"
                    aria-controls="painel-login-ldap"
                    aria-selected={method === 'ldap'}
                    tabIndex={method === 'ldap' ? 0 : -1}
                    className="stitch-tab"
                    onClick={() => setMethod('ldap')}
                    onKeyDown={switchMethod}
                  >
                    LDAP/SOGO
                  </button>
                  <button
                    ref={passwordTab}
                    type="button"
                    role="tab"
                    id="tab-login-padrao"
                    aria-controls="painel-login-padrao"
                    aria-selected={method === 'password'}
                    tabIndex={method === 'password' ? 0 : -1}
                    className="stitch-tab"
                    onClick={() => setMethod('password')}
                    onKeyDown={switchMethod}
                  >
                    Padrão
                  </button>
                </div>
              )}

              {/* LDAP Panel */}
              <section
                id="painel-login-ldap"
                role="tabpanel"
                aria-labelledby="tab-login-ldap"
                hidden={method !== 'ldap'}
                className="stitch-form"
              >
                <form className="stitch-form" onSubmit={handleLdapSubmit} noValidate>
                  {loginErrorParam && (
                    <div className="stitch-alert stitch-alert-error" role="alert">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        error
                      </span>
                      <span>
                        Não foi possível concluir o login ou sua identidade ainda não está
                        vinculada. Procure a administração da PRGD.
                      </span>
                    </div>
                  )}

                  {ldapError && (
                    <div className="stitch-alert stitch-alert-error" role="alert">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        error
                      </span>
                      <span>{ldapError}</span>
                    </div>
                  )}

                  <fieldset className="stitch-fieldset" disabled={ldapBusy}>
                    <div className="stitch-field">
                      <label htmlFor="ldap-user" className="stitch-label">
                        E-mail ou login LDAP/SOGO
                      </label>
                      <div className="stitch-input-wrap">
                        <span
                          className="material-symbols-outlined stitch-input-icon"
                          aria-hidden="true"
                        >
                          mail
                        </span>
                        <input
                          id="ldap-user"
                          name="username"
                          type="text"
                          required
                          maxLength={254}
                          autoComplete="username"
                          placeholder="nome.sobrenome@orgao.pe.gov.br"
                          value={ldapUsername}
                          onChange={(e) => setLdapUsername(e.target.value)}
                          className="stitch-input stitch-input-with-left"
                        />
                      </div>
                    </div>

                    <div className="stitch-field">
                      <div className="stitch-field-row">
                        <label htmlFor="ldap-password" className="stitch-label">
                          Senha
                        </label>
                        <span
                          className="stitch-link-btn"
                          style={{ visibility: 'hidden', pointerEvents: 'none', userSelect: 'none' }}
                          aria-hidden="true"
                        >
                          Esqueci minha senha
                        </span>
                      </div>
                      <div className="stitch-input-wrap">
                        <span
                          className="material-symbols-outlined stitch-input-icon"
                          aria-hidden="true"
                        >
                          lock
                        </span>
                        <input
                          id="ldap-password"
                          name="password"
                          type={showLdapPassword ? 'text' : 'password'}
                          required
                          maxLength={128}
                          autoComplete="current-password"
                          placeholder="••••••••"
                          value={ldapPassword}
                          onChange={(e) => setLdapPassword(e.target.value)}
                          className="stitch-input stitch-input-with-left stitch-input-with-right"
                        />
                        <button
                          type="button"
                          className="stitch-pw-toggle"
                          aria-label="Mostrar ou ocultar senha LDAP"
                          aria-pressed={showLdapPassword}
                          onClick={() => setShowLdapPassword((v) => !v)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            {showLdapPassword ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="stitch-btn-primary stitch-btn-full stitch-btn-between"
                      disabled={ldapBusy}
                    >
                      <span className="stitch-btn-inner">
                        <span className="material-symbols-outlined" aria-hidden="true">
                          dns
                        </span>
                        <span>{ldapBusy ? 'Autenticando…' : 'Entrar com LDAP/SOGO'}</span>
                      </span>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        arrow_forward
                      </span>
                    </button>
                  </fieldset>
                </form>
              </section>

              {/* Padrão Panel */}
              <section
                id="painel-login-padrao"
                role="tabpanel"
                aria-labelledby="tab-login-padrao"
                hidden={method !== 'password'}
                className="stitch-form"
              >
                <PasswordAccess
                  reload={reload}
                  unavailable={!session.passwordLogin}
                  emailConfigured={session.emailConfigured}
                  resetToken={resetToken}
                  initialProvisional={initialProvisional}
                  onResetDone={clearResetToken}
                  onToast={showToast}
                  onViewChange={setPasswordSubView}
                />
              </section>

              {!hideOuterAuthChrome &&
                session.authMode === 'development' &&
                session.developmentUsers.length > 0 && (
                  <div className="stitch-dev-box">
                    <label htmlFor="dev-account-select" className="stitch-label">
                      Conta de desenvolvimento
                    </label>
                    <div className="stitch-dev-row">
                      <select
                        id="dev-account-select"
                        className="stitch-input"
                        value={selectedDevUser}
                        onChange={(e) => setSelectedDevUser(e.target.value)}
                      >
                        <option value="">Selecione uma conta</option>
                        {session.developmentUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.full_name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="stitch-dev-btn"
                        disabled={!selectedDevUser || devBusy}
                        onClick={handleDevelopmentLogin}
                        aria-label="Entrar no ambiente de testes"
                      >
                        <span>Entrar</span>
                        <span className="material-symbols-outlined" aria-hidden="true">
                          arrow_forward
                        </span>
                      </button>
                    </div>
                    {devError && (
                      <div className="stitch-alert stitch-alert-error" role="alert">
                        <span className="material-symbols-outlined" aria-hidden="true">
                          error
                        </span>
                        <span>{devError}</span>
                      </div>
                    )}
                  </div>
                )}
            </>
          )}
        </section>
      </main>

      {/* Institutional Footer with Official ATI Logo */}
      <footer className="stitch-login-footer">
        <div className="stitch-footer-inner">
          <span className="stitch-footer-text">
            ATI/PE · Gerência de Relacionamento do Governo Digital
          </span>
          <div className="stitch-footer-right">
            <img
              src={atiLogo}
              width={191}
              height={222}
              alt="ATI — Agência Estadual de Tecnologia da Informação"
              className="stitch-ati-logo"
            />
            <span className="stitch-footer-version">Versão inicial 0.1.0</span>
          </div>
        </div>
      </footer>

      {toast && (
        <div className="stitch-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
