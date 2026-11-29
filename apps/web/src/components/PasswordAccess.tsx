import { PhoneInput } from './LocalizedInputs';
import { useState } from 'react';
import { api } from '../api';
import { ErrorNotice, Form, inputValue } from './Interface';

export default function PasswordAccess({
  reload,
  reconfirm = false,
  unavailable = false,
}: {
  reload: () => Promise<void>;
  reconfirm?: boolean;
  unavailable?: boolean;
}) {
  const [first, setFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(data: FormData) {
    if (unavailable) return;
    setError('');
    setBusy(true);
    const email = inputValue(data, 'email');
    const password = String(data.get('password') ?? '');
    try {
      if (first) {
        await api('/auth/primeiro-acesso', {
          email,
          password,
          code: inputValue(data, 'code'),
          phone: inputValue(data, 'phone'),
          registrationNumber: inputValue(data, 'registration'),
          affiliation: inputValue(data, 'affiliation'),
        });
      } else {
        await api('/auth/senha', { email, password, reauth: reconfirm });
      }
      if (reconfirm) window.history.replaceState(null, '', '/');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="password-access"
      aria-label={reconfirm ? 'Confirmar identidade' : 'Conta PRGD'}
    >
      <h3>{reconfirm ? 'Confirme seu acesso' : first ? 'Primeiro acesso' : 'Conta PRGD'}</h3>
      {unavailable && (
        <p className="field-help">
          A entrada por e-mail e senha será habilitada após a configuração do envio de convites.
        </p>
      )}
      {first && (
        <p>Informe o código de 8 dígitos recebido por e-mail e escolha sua senha definitiva.</p>
      )}
      <ErrorNotice message={error} />
      <fieldset className="login-credentials" disabled={unavailable}>
        <Form
          busy={busy}
          onSubmit={submit}
          submitLabel={first ? 'Ativar minha conta' : reconfirm ? 'Confirmar' : 'Entrar'}
        >
          <label>
            E-mail
            <input name="email" type="email" autoComplete="username" required maxLength={254} />
          </label>
          {first && (
            <label>
              Código provisório
              <input
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{8}"
                maxLength={8}
                required
              />
            </label>
          )}
          <label>
            {first ? 'Nova senha (mínimo 12 caracteres)' : 'Senha'}
            <input
              key={String(first)}
              name="password"
              type="password"
              required
              minLength={first ? 12 : undefined}
              maxLength={128}
              autoComplete={first ? 'new-password' : 'current-password'}
            />
          </label>
          {first && (
            <>
              <label>
                Telefone
                <PhoneInput name="phone" autoComplete="tel" required />
              </label>
              <label>
                Matrícula (opcional)
                <input name="registration" maxLength={80} />
              </label>
              <label>
                Empresa ou órgão
                <input name="affiliation" autoComplete="organization" required maxLength={180} />
              </label>
            </>
          )}
        </Form>
      </fieldset>
      {reconfirm && (
        <a className="text-button" href="/">
          Voltar ao PRGD
        </a>
      )}
      {!reconfirm && !unavailable && (
        <button
          className="text-button"
          type="button"
          disabled={busy}
          onClick={() => {
            setFirst(!first);
            setError('');
          }}
        >
          {first ? 'Voltar para entrar com senha' : 'Primeiro acesso com código provisório'}
        </button>
      )}
    </section>
  );
}
