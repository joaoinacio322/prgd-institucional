import PasswordAccess from '../components/PasswordAccess';
import BrandLogo from '../components/BrandLogo';
import { useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { api } from '../api';
import type { Session } from '../types';
import { ErrorNotice } from '../components/Interface';
export default function Access({
  session,
  reload,
}: {
  session: Session;
  reload: () => Promise<void>;
}) {
  const [selected, setSelected] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [method, setMethod] = useState<'ldap' | 'password'>('ldap');
  const ldapTab = useRef<HTMLButtonElement>(null);
  const passwordTab = useRef<HTMLButtonElement>(null);
  function switchMethod(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const next = key === 'Home' || (key !== 'End' && method === 'password') ? 'ldap' : 'password';
    setMethod(next);
    (next === 'ldap' ? ldapTab : passwordTab).current?.focus();
  }
  async function developmentLogin() {
    setBusy(true);
    setError('');
    try {
      await api('/auth/development', { personId: selected });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const reconfirm =
    session.authenticated && new URLSearchParams(location.search).has('reconfirmar');
  return (
    <main className="access-page">
      <div className="access-identity">
        <BrandLogo />
        <h1>PRGD</h1>
        <p>
          Plataforma de Relacionamento
          <br />
          do Governo Digital
        </p>
        <small>Agência Estadual de Tecnologia da Informação</small>
      </div>
      <section className="access-card">
        <h2>Acesse sua plataforma</h2>
        {reconfirm ? (
          <PasswordAccess reload={reload} reconfirm />
        ) : (
          <>
            <div className="login-methods" role="tablist" aria-label="Forma de entrada">
              <button
                ref={ldapTab}
                type="button"
                role="tab"
                id="tab-login-ldap"
                aria-controls="painel-login-ldap"
                aria-selected={method === 'ldap'}
                tabIndex={method === 'ldap' ? 0 : -1}
                onClick={() => setMethod('ldap')}
                onKeyDown={switchMethod}
              >
                LDAP
              </button>
              <button
                ref={passwordTab}
                type="button"
                role="tab"
                id="tab-login-padrao"
                aria-controls="painel-login-padrao"
                aria-selected={method === 'password'}
                tabIndex={method === 'password' ? 0 : -1}
                onClick={() => setMethod('password')}
                onKeyDown={switchMethod}
              >
                Padrão
              </button>
            </div>
            <section
              id="painel-login-ldap"
              role="tabpanel"
              aria-labelledby="tab-login-ldap"
              hidden={method !== 'ldap'}
              className="login-panel"
            >
              {session.authMode === 'development' ? (
                <>
                  <label>
                    Conta de desenvolvimento
                    <select value={selected} onChange={(e) => setSelected(e.target.value)}>
                      <option value="">Selecione uma conta</option>
                      {session.developmentUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="primary wide"
                    disabled={!selected || busy}
                    onClick={developmentLogin}
                  >
                    Entrar no ambiente de testes <ArrowRight size={17} />
                  </button>
                  <ErrorNotice message={error} />
                </>
              ) : session.authMode === 'google' || session.authMode === 'oidc' ? (
                <>
                  {session.authMode === 'google' && (
                    <p className="field-help">
                      Na homologação, use o Google para testar o acesso institucional.
                    </p>
                  )}
                  {session.identityPilot && (
                    <p className="notice">
                      Piloto local com contas fictícias. Use senha e código do Authenticator.
                    </p>
                  )}
                  {new URLSearchParams(location.search).has('loginError') && (
                    <p className="notice">
                      Não foi possível concluir o login. Tente novamente ou procure a administração.
                    </p>
                  )}
                  <a className="primary wide" href="/auth/login">
                    {session.authMode === 'google'
                      ? 'Entrar com Google'
                      : session.identityPilot
                        ? 'Entrar no piloto com Authenticator'
                        : 'Entrar com LDAP da ATI'}
                    <ArrowRight size={17} />
                  </a>
                </>
              ) : (
                <p className="field-help">A entrada institucional ainda está em configuração.</p>
              )}
            </section>
            <section
              id="painel-login-padrao"
              role="tabpanel"
              aria-labelledby="tab-login-padrao"
              hidden={method !== 'password'}
              className="login-panel"
            >
              <PasswordAccess reload={reload} unavailable={!session.passwordLogin} />
            </section>
          </>
        )}
      </section>
      <p className="access-footer">
        ATI/PE · Gerência de Relacionamento do Governo Digital
        <br />
        Versão inicial 0.1.0
      </p>
    </main>
  );
}
