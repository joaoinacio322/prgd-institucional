import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';

type PasswordView = 'login' | 'provisional' | 'forgot' | 'reset';

export default function PasswordAccess({
  reload,
  reconfirm = false,
  unavailable = false,
  emailConfigured = true,
  resetToken = '',
  initialProvisional = false,
  onResetDone,
  onToast,
  onViewChange,
}: {
  reload: () => Promise<void>;
  reconfirm?: boolean;
  unavailable?: boolean;
  emailConfigured?: boolean;
  resetToken?: string;
  initialProvisional?: boolean;
  onResetDone?: () => void;
  onToast?: (message: string) => void;
  onViewChange?: (view: PasswordView) => void;
}) {
  const [view, setView] = useState<PasswordView>(
    resetToken ? 'reset' : initialProvisional ? 'provisional' : 'login',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Campos controlados para validação clara e feedback imediato
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Primeiro acesso
  const [code, setCode] = useState('');

  // Validação do token de redefinição
  const [resetState, setResetState] = useState<'checking' | 'valid' | 'invalid'>(
    resetToken ? 'checking' : 'invalid',
  );

  useEffect(() => {
    onViewChange?.(view);
  }, [view, onViewChange]);

  useEffect(() => {
    if (!resetToken) return;
    setView('reset');
    setError('');
    setSuccess('');
    if (unavailable) {
      setResetState('invalid');
      setError('A redefinição de senha estará disponível após a ativação da Conta Padrão neste ambiente.');
      return;
    }
    setResetState('checking');
    let active = true;
    api<{ valid: boolean }>(`/auth/redefinir-senha?token=${encodeURIComponent(resetToken)}`)
      .then((res) => {
        if (!active) return;
        setResetState(res.valid ? 'valid' : 'invalid');
        if (!res.valid) {
          setError(
            'Este link de redefinição é inválido, já foi utilizado ou expirou. Solicite um novo link.',
          );
        }
      })
      .catch((e) => {
        if (!active) return;
        setResetState('invalid');
        setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, [resetToken, unavailable]);

  function switchView(next: PasswordView) {
    setView(next);
    setError('');
    setSuccess('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  async function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailable || busy) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Informe seu e-mail e sua senha para entrar.');
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await api('/auth/senha', { email: cleanEmail, password, reauth: reconfirm });
      if (reconfirm) window.history.replaceState(null, '', '/');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleProvisionalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailable || busy) return;
    const cleanEmail = email.trim();
    const cleanCode = code.trim().toUpperCase();

    if (!cleanEmail) {
      setError('Informe o e-mail cadastrado.');
      return;
    }
    if (!/^(\d{8}|PRGD-[A-Z0-9]{6})$/.test(cleanCode)) {
      setError(
        'Informe o código provisório válido enviado pela equipe PRGD (ex.: PRGD-XXXXXX ou 8 dígitos).',
      );
      return;
    }
    if (password.length < 12) {
      setError('A nova senha deve ter pelo menos 12 caracteres.');
      return;
    }
    if (/^\d+$/.test(password)) {
      setError('Escolha uma senha com pelo menos um caractere que não seja número.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas informadas não conferem.');
      return;
    }

    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await api('/auth/primeiro-acesso', {
        email: cleanEmail,
        code: cleanCode,
        password,
      });
      onToast?.('Conta ativada com sucesso! Redirecionando...');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailable || busy) return;
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Informe o e-mail cadastrado na Conta PRGD.');
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; message: string }>('/auth/esqueci-senha', {
        email: cleanEmail,
      });
      const msg = res.message || 'Link de redefinição enviado para o e-mail informado.';
      setSuccess(msg);
      onToast?.(msg);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailable || busy || resetState !== 'valid') return;
    if (password.length < 12) {
      setError('A nova senha deve ter pelo menos 12 caracteres.');
      return;
    }
    if (/^\d+$/.test(password)) {
      setError('Escolha uma senha com pelo menos um caractere que não seja número.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas informadas não coincidem.');
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await api('/auth/redefinir-senha', { token: resetToken, password });
      onResetDone?.();
      switchView('login');
      const msg = 'Senha redefinida com sucesso. Entre com sua nova senha.';
      setSuccess(msg);
      onToast?.(msg);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const sectionLabel = reconfirm ? 'Confirmar identidade' : 'Conta PRGD';

  if (view === 'reset' && !reconfirm) {
    return (
      <section className="stitch-form" aria-label={sectionLabel}>
        <div className="stitch-panel-header">
          <span className="stitch-panel-title">Redefinir senha</span>
          <button
            type="button"
            className="stitch-link-btn"
            onClick={() => {
              onResetDone?.();
              switchView('login');
            }}
          >
            Voltar ao login
          </button>
        </div>

        {resetState === 'checking' ? (
          <p className="stitch-helper-text">Validando link de redefinição…</p>
        ) : resetState === 'invalid' ? (
          <>
            <div className="stitch-alert stitch-alert-error" role="alert">
              <span className="material-symbols-outlined" aria-hidden="true">
                error
              </span>
              <span>
                {error ||
                  'Este link de redefinição é inválido, já foi utilizado ou expirou. Solicite um novo link.'}
              </span>
            </div>
            <button
              type="button"
              className="stitch-btn-primary stitch-btn-full stitch-btn-between"
              onClick={() => {
                onResetDone?.();
                switchView('forgot');
              }}
            >
              <span className="stitch-btn-inner">
                <span className="material-symbols-outlined" aria-hidden="true">
                  mail
                </span>
                <span>Solicitar novo link</span>
              </span>
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </>
        ) : (
          <form className="stitch-form" onSubmit={handleResetSubmit} noValidate>
            <p className="stitch-helper-text">
              Escolha uma nova senha definitiva para sua Conta PRGD (mínimo de 12 caracteres, com
              pelo menos um caractere não numérico).
            </p>
            {error && (
              <div className="stitch-alert stitch-alert-error" role="alert">
                <span className="material-symbols-outlined" aria-hidden="true">
                  error
                </span>
                <span>{error}</span>
              </div>
            )}
            <fieldset className="stitch-fieldset" disabled={unavailable || busy}>
              <div className="stitch-field">
                <label htmlFor="reset-password" className="stitch-label">
                  Nova senha (mínimo 12 caracteres)
                </label>
                <div className="stitch-input-wrap">
                  <span className="material-symbols-outlined stitch-input-icon" aria-hidden="true">
                    lock
                  </span>
                  <input
                    id="reset-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="stitch-input stitch-input-with-left stitch-input-with-right"
                  />
                  <button
                    type="button"
                    className="stitch-pw-toggle"
                    aria-label="Mostrar ou ocultar senha"
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="stitch-field">
                <label htmlFor="reset-confirm-password" className="stitch-label">
                  Confirmar nova senha
                </label>
                <div className="stitch-input-wrap">
                  <span className="material-symbols-outlined stitch-input-icon" aria-hidden="true">
                    lock
                  </span>
                  <input
                    id="reset-confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="••••••••••••"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="stitch-input stitch-input-with-left stitch-input-with-right"
                  />
                  <button
                    type="button"
                    className="stitch-pw-toggle"
                    aria-label="Mostrar ou ocultar confirmação de senha"
                    aria-pressed={showConfirmPassword}
                    onClick={() => setShowConfirmPassword((v) => !v)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {showConfirmPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="stitch-btn-primary stitch-btn-full stitch-btn-between"
                disabled={busy}
              >
                <span className="stitch-btn-inner">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    lock_reset
                  </span>
                  <span>{busy ? 'Redefinindo…' : 'Redefinir senha'}</span>
                </span>
                <span className="material-symbols-outlined" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </fieldset>
          </form>
        )}
      </section>
    );
  }

  if (view === 'forgot' && !reconfirm) {
    return (
      <section className="stitch-form" aria-label={sectionLabel}>
        <form className="stitch-form" onSubmit={handleForgotSubmit} noValidate>
          <div className="stitch-panel-header">
            <span className="stitch-panel-title">Recuperar senha</span>
            <button
              type="button"
              className="stitch-link-btn"
              disabled={busy}
              onClick={() => switchView('login')}
            >
              Voltar ao login
            </button>
          </div>

          <p className="stitch-helper-text">
            Informe seu e-mail cadastrado na Conta PRGD para receber o link de redefinição de senha.
          </p>

          {!emailConfigured && (
            <div className="stitch-alert stitch-alert-warning" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">
                info
              </span>
              <span>
                O serviço de envio de e-mail ainda não está configurado neste ambiente. Caso precise
                redefinir sua senha, procure a equipe PRGD.
              </span>
            </div>
          )}

          {error && (
            <div className="stitch-alert stitch-alert-error" role="alert">
              <span className="material-symbols-outlined" aria-hidden="true">
                error
              </span>
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="stitch-alert stitch-alert-success" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">
                check_circle
              </span>
              <span>{success}</span>
            </div>
          )}

          <fieldset className="stitch-fieldset" disabled={unavailable || busy}>
            <div className="stitch-field">
              <label htmlFor="forgot-email" className="stitch-label">
                E-mail cadastrado
              </label>
              <div className="stitch-input-wrap">
                <span className="material-symbols-outlined stitch-input-icon" aria-hidden="true">
                  mail
                </span>
                <input
                  id="forgot-email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  placeholder="nome@ati.pe.gov.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="stitch-input stitch-input-with-left"
                />
              </div>
            </div>

            <button
              type="submit"
              className="stitch-btn-primary stitch-btn-full stitch-btn-between"
              disabled={unavailable || busy}
            >
              <span className="stitch-btn-inner">
                <span className="material-symbols-outlined" aria-hidden="true">
                  mail
                </span>
                <span>{busy ? 'Enviando…' : 'Enviar link de redefinição'}</span>
              </span>
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </fieldset>
        </form>
      </section>
    );
  }

  if (view === 'provisional' && !reconfirm) {
    return (
      <section className="stitch-form" aria-label="Primeiro acesso com código provisório">
        <div className="stitch-card-header-between">
          <div className="stitch-card-header-left">
            <span className="stitch-card-accent" aria-hidden="true" />
            <h1 className="stitch-card-title">Primeiro acesso</h1>
          </div>
          <button
            type="button"
            className="stitch-back-link"
            disabled={busy}
            onClick={() => switchView('login')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_back
            </span>
            <span>Voltar ao login</span>
          </button>
        </div>

        <div className="stitch-subhead-block">
          <div className="stitch-subhead-row">
            <span className="stitch-panel-title">Conta Padrão</span>
            <span className="stitch-badge">Código provisório</span>
          </div>
          <p className="stitch-helper-text">
            Para contas sem LDAP/SOGO: informe o código provisório enviado pelo administrador e
            defina sua senha pessoal.
          </p>
        </div>

        <form className="stitch-form" onSubmit={handleProvisionalSubmit} noValidate>
          {error && (
            <div className="stitch-alert stitch-alert-error" role="alert">
              <span className="material-symbols-outlined" aria-hidden="true">
                error
              </span>
              <span>{error}</span>
            </div>
          )}

          <fieldset className="stitch-fieldset" disabled={unavailable || busy}>
            <div className="stitch-field">
              <label htmlFor="prov-email" className="stitch-label">
                E-mail cadastrado
              </label>
              <input
                id="prov-email"
                name="email"
                type="email"
                required
                maxLength={254}
                autoComplete="username"
                placeholder="nome@ati.pe.gov.br"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="stitch-input"
              />
            </div>

            <div className="stitch-field">
              <div className="stitch-field-row">
                <label htmlFor="prov-code" className="stitch-label">
                  Código provisório
                </label>
                <span className="stitch-mono-tag">Uso único</span>
              </div>
              <input
                id="prov-code"
                name="code"
                type="text"
                maxLength={16}
                required
                autoComplete="one-time-code"
                placeholder="PRGD-XXXXXX"
                value={code}
                onChange={(e) =>
                  setCode(
                    e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9-]/g, '')
                      .slice(0, 16),
                  )
                }
                className="stitch-input stitch-input-mono stitch-input-code"
              />
            </div>

            <div className="stitch-field">
              <label htmlFor="prov-password" className="stitch-label">
                Nova senha
              </label>
              <div className="stitch-input-wrap">
                <input
                  id="prov-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Mínimo de 12 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="stitch-input stitch-input-with-right"
                />
                <button
                  type="button"
                  className="stitch-pw-toggle"
                  aria-label="Mostrar nova senha"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <div className="stitch-field">
              <label htmlFor="prov-confirm-password" className="stitch-label">
                Confirmar nova senha
              </label>
              <div className="stitch-input-wrap">
                <input
                  id="prov-confirm-password"
                  name="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Repita a nova senha"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="stitch-input stitch-input-with-right"
                />
                <button
                  type="button"
                  className="stitch-pw-toggle"
                  aria-label="Mostrar confirmação de senha"
                  aria-pressed={showConfirmPassword}
                  onClick={() => setShowConfirmPassword((v) => !v)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {showConfirmPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="stitch-btn-primary stitch-btn-full stitch-btn-between"
              disabled={unavailable || busy}
            >
              <span className="stitch-btn-inner">
                <span className="material-symbols-outlined" aria-hidden="true">
                  verified_user
                </span>
                <span>{busy ? 'Ativando…' : 'Ativar conta e entrar'}</span>
              </span>
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_forward
              </span>
            </button>

            <div className="stitch-prov-footer">
              <span className="stitch-helper-text">Não recebeu o código?</span>
              <button
                type="button"
                className="stitch-link-btn"
                disabled={busy}
                onClick={() =>
                  onToast?.('Solicite um novo código provisório ao administrador da ATI/PE.')
                }
              >
                Solicitar novo código
              </button>
            </div>
          </fieldset>
        </form>
      </section>
    );
  }

  return (
    <section className="stitch-form" aria-label={sectionLabel}>
      <form className="stitch-form" onSubmit={handleLoginSubmit} noValidate>
        {reconfirm && (
          <div className="stitch-panel-header">
            <span className="stitch-panel-title">Confirme seu acesso</span>
          </div>
        )}

        {unavailable && (
          <div className="stitch-alert stitch-alert-warning" role="status">
            <span className="material-symbols-outlined" aria-hidden="true">
              info
            </span>
            <span>
              A entrada por e-mail e senha será habilitada após a configuração do envio de convites.
            </span>
          </div>
        )}

        {error && (
          <div className="stitch-alert stitch-alert-error" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">
              error
            </span>
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="stitch-alert stitch-alert-success" role="status">
            <span className="material-symbols-outlined" aria-hidden="true">
              check_circle
            </span>
            <span>{success}</span>
          </div>
        )}

        <fieldset className="stitch-fieldset" disabled={unavailable || busy}>
          <div className="stitch-field">
            <label htmlFor="login-email" className="stitch-label">
              E-mail
            </label>
            <div className="stitch-input-wrap">
              <span className="material-symbols-outlined stitch-input-icon" aria-hidden="true">
                mail
              </span>
              <input
                id="login-email"
                name="email"
                type="email"
                required
                maxLength={254}
                autoComplete="username"
                placeholder="nome@ati.pe.gov.br"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="stitch-input stitch-input-with-left"
              />
            </div>
          </div>

          <div className="stitch-field">
            <div className="stitch-field-row">
              <label htmlFor="login-password" className="stitch-label">
                Senha
              </label>
              {!reconfirm && !unavailable && (
                <button
                  type="button"
                  className="stitch-link-btn"
                  disabled={busy}
                  onClick={() => switchView('forgot')}
                >
                  Esqueci minha senha
                </button>
              )}
            </div>
            <div className="stitch-input-wrap">
              <span className="material-symbols-outlined stitch-input-icon" aria-hidden="true">
                lock
              </span>
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                maxLength={128}
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="stitch-input stitch-input-with-left stitch-input-with-right"
              />
              <button
                type="button"
                className="stitch-pw-toggle"
                aria-label="Mostrar ou ocultar senha"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((v) => !v)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="stitch-btn-primary stitch-btn-full stitch-btn-between"
            disabled={unavailable || busy}
          >
            <span className="stitch-btn-inner">
              <span className="material-symbols-outlined" aria-hidden="true">
                login
              </span>
              <span>
                {busy
                  ? 'Entrando…'
                  : reconfirm
                    ? 'Confirmar'
                    : 'Entrar com conta Padrão'}
              </span>
            </span>
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_forward
            </span>
          </button>

          {reconfirm && (
            <div className="stitch-prov-footer">
              <a className="stitch-link-btn" href="/">
                Voltar ao PRGD
              </a>
            </div>
          )}
        </fieldset>
      </form>
    </section>
  );
}
