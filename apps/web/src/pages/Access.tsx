import PasswordAccess from '../components/PasswordAccess';
import BrandLogo from '../components/BrandLogo';
import { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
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
        <span className="eyebrow">RELACIONAMENTO INSTITUCIONAL</span>
        <h2>Acesse sua plataforma</h2>
        <p>Um espaço para conectar órgãos, equipes e oportunidades de participação.</p>
        {!reconfirm && (
          <section className="login-option" aria-labelledby="ldap-access">
            <h3 id="ldap-access">LDAP da ATI</h3>
            {session.authMode === 'oidc' ? (
              <>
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
                  {session.identityPilot
                    ? 'Entrar no piloto com Authenticator'
                    : 'Entrar com LDAP da ATI'}
                  <ArrowRight size={17} />
                </a>
              </>
            ) : (
              <p className="field-help">
                Indisponível neste ambiente. Aguardando a integração com o LDAP da ATI.
              </p>
            )}
          </section>
        )}
        {session.passwordLogin ? (
          <PasswordAccess reload={reload} reconfirm={reconfirm} />
        ) : (
          !reconfirm && (
            <section className="password-access" aria-label="Conta PRGD">
              <h3>Conta PRGD</h3>
              <p className="field-help">
                Entrada por e-mail e senha disponível após a configuração do envio de convites.
              </p>
            </section>
          )
        )}
        {!reconfirm && session.authMode === 'google' && (
          <section className="password-access login-option" aria-label="Acesso de homologação">
            <h3>Login institucional em homologação</h3>
            {new URLSearchParams(location.search).has('loginError') && (
              <p className="notice">
                Não foi possível entrar. Use uma conta Google com e-mail verificado. Se persistir,
                procure a administração.
              </p>
            )}
            <a className="primary wide" href="/auth/login">
              Entrar com Google <ArrowRight size={17} />
            </a>
            <div className="privacy">
              <ShieldCheck size={18} />
              <p>
                Ao continuar, seu nome e e-mail verificado serão registrados no PRGD para
                identificar sua conta.
              </p>
            </div>
          </section>
        )}
        {!reconfirm && session.authMode === 'development' && (
          <section className="password-access login-option" aria-label="Acesso de teste">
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
          </section>
        )}
        <ErrorNotice message={error} />
      </section>
      <p className="access-footer">
        ATI/PE · Gerência de Relacionamento do Governo Digital
        <br />
        Versão inicial 0.1.0
      </p>
    </main>
  );
}
