import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { PhoneInput } from './LocalizedInputs';

type PasswordView = 'login' | 'provisional' | 'forgot' | 'reset';

export default function PasswordAccess({
  reload,
  reconfirm = false,
  unavailable = false,
  emailConfigured = true,
  resetToken = '',
  onResetDone,
  onToast,
}: {
  reload: () => Promise<void>;
  reconfirm?: boolean;
  unavailable?: boolean;
  emailConfigured?: boolean;
  resetToken?: string;
  onResetDone?: () => void;
  onToast?: (message: string) => void;
}) {
  const [view, setView] = useState<PasswordView>(resetToken ? 'reset' : 'login');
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
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [affiliation, setAffiliation] = useState('');

  // Validação do token de redefinição
  const [resetState, setResetState] = useState<'checking' | 'valid' | 'invalid'>(
    resetToken ? 'checking' : 'invalid',
  );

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
    const data = new FormData(event.currentTarget);
    const cleanEmail = email.trim();
    const cleanCode = code.trim().toUpperCase();
    const phone = String(data.get('phone') ?? '').trim();
    const cleanAffiliation = affiliation.trim();

    if (!cleanEmail) {
      setError('Informe o e-mail institucional cadastrado no convite.');
      return;
    }
    if (!/^(?:PRGD-[A-Z0-9]{4}-[A-Z]{2}|[0-9]{8})$/.test(cleanCode)) {
      setError('Informe o código provisório enviado por e-mail.');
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
    if (phone.replace(/\D/g, '').length < 8) {
      setError('Informe um número de telefone válido.');
      return;
    }
    if (cleanAffiliation.length < 2) {
      setError('Informe a empresa ou órgão.');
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
        phone,
        registrationNumber: registrationNumber.trim() || undefined,
        affiliation: cleanAffiliation,
      });
      onToast?.('Conta ativada com sucesso!');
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
              className="stitch-btn-primary stitch-btn-full"
              onClick={() => {
                onResetDone?.();
                switchView('forgot');
              }}
            >
              Solicitar novo link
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

              <button type="submit" className="stitch-btn-primary stitch-btn-full" disabled={busy}>
                {busy ? 'Redefinindo…' : 'Redefinir senha'}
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
              className="stitch-btn-primary stitch-btn-full"
              disabled={unavailable || busy}
            >
              {busy ? 'Enviando…' : 'Enviar link de redefinição'}
            </button>
          </fieldset>
        </form>
      </section>
    );
  }

  if (view === 'provisional' && !reconfirm) {
    return (
      <section className="stitch-form" aria-label={sectionLabel}>
        <form className="stitch-form" onSubmit={handleProvisionalSubmit} noValidate>
          <div className="stitch-panel-header">
            <span className="stitch-panel-title">Primeiro acesso</span>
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
            Informe seu e-mail institucional, o código provisório enviado pela equipe
            PRGD e defina sua senha definitiva.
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
              <label htmlFor="prov-email" className="stitch-label">
                E-mail
              </label>
              <div className="stitch-input-wrap">
                <span className="material-symbols-outlined stitch-input-icon" aria-hidden="true">
                  mail
                </span>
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
                  className="stitch-input stitch-input-with-left"
                />
              </div>
            </div>

            <div className="stitch-field">
              <label htmlFor="prov-code" className="stitch-label">
                Código provisório
              </label>
              <input
                id="prov-code"
                name="code"
                type="text"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={12}
                required
                autoComplete="one-time-code"
                placeholder="PRGD-0000-PE"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="stitch-input stitch-input-mono"
              />
            </div>

            <div className="stitch-field">
              <label htmlFor="prov-password" className="stitch-label">
                Nova senha (mínimo 12 caracteres)
              </label>
              <div className="stitch-input-wrap">
                <span className="material-symbols-outlined stitch-input-icon" aria-hidden="true">
                  lock
                </span>
                <input
                  id="prov-password"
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

            <div className="stitch-grid-2">
              <div className="stitch-field">
                <label htmlFor="prov-phone" className="stitch-label">
                  Telefone
                </label>
                <PhoneInput
                  id="prov-phone"
                  name="phone"
                  autoComplete="tel"
                  required
                  className="stitch-input"
                />
              </div>
              <div className="stitch-field">
                <label htmlFor="prov-registration" className="stitch-label">
                  Matrícula (opcional)
                </label>
                <input
                  id="prov-registration"
                  name="registration"
                  maxLength={80}
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                  className="stitch-input"
                />
              </div>
            </div>

            <div className="stitch-field">
              <label htmlFor="prov-affiliation" className="stitch-label">
                Empresa ou órgão
              </label>
              <input
                id="prov-affiliation"
                name="affiliation"
                autoComplete="organization"
                required
                maxLength={180}
                value={affiliation}
                onChange={(e) => setAffiliation(e.target.value)}
                className="stitch-input"
              />
            </div>

            <button
              type="submit"
              className="stitch-btn-primary stitch-btn-full"
              disabled={unavailable || busy}
            >
              {busy ? 'Validando…' : 'Validar código e definir senha'}
            </button>
          </fieldset>
        </form>
      </section>
    );
  }

  return (
    <section className="stitch-form" aria-label={sectionLabel}>
      <form className="stitch-form" onSubmit={handleLoginSubmit} noValidate>
        <div className="stitch-panel-header">
          <span className="stitch-panel-title">
            {reconfirm ? 'Confirme seu acesso' : 'Conta PRGD'}
          </span>
          {!reconfirm && <span className="stitch-badge">Acesso local</span>}
        </div>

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

          <div className="stitch-form-footer">
            {reconfirm ? (
              <a className="stitch-link-btn" href="/">
                Voltar ao PRGD
              </a>
            ) : (
              <button
                type="button"
                className="stitch-link-btn"
                disabled={unavailable || busy}
                onClick={() => switchView('provisional')}
              >
                Primeiro acesso com código provisório
              </button>
            )}
            <button
              type="submit"
              className="stitch-btn-primary"
              disabled={unavailable || busy}
            >
              <span>{busy ? 'Entrando…' : reconfirm ? 'Confirmar' : 'Entrar'}</span>
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
