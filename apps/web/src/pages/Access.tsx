import { useState } from 'react';
import { ArrowRight, ShieldCheck, Info } from 'lucide-react';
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
  return (
    <main className="access-page">
      <div className="access-identity">
        <div className="logo">
          P<span>•</span>
        </div>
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
        {session.authMode === 'development' ? (
          <>
            <div className="notice">
              <Info size={18} />
              <span>
                Desenvolvimento local com dados fictícios. Selecione uma conta de teste; nenhuma
                senha institucional é solicitada.
              </span>
            </div>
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
              Entrar no ambiente de testes
              <ArrowRight size={17} />
            </button>
          </>
        ) : session.authMode === 'google' ? (
          <>
            {new URLSearchParams(location.search).has('loginError') && (
              <div className="notice">
                Não foi possível entrar. Use uma conta Google com e-mail verificado. Se persistir,
                procure a administração.
              </div>
            )}
            <a className="primary wide" href="/auth/login">
              Entrar com Google <ArrowRight size={17} />
            </a>
            <div className="privacy">
              <ShieldCheck size={18} />
              <p>
                Ao continuar, seu nome e e-mail verificado serão registrados no PRGD para
                identificar sua conta. O acesso aos órgãos depende de aprovação. O PRGD não recebe
                sua senha nem acessa suas mensagens.
              </p>
            </div>
          </>
        ) : session.authMode === 'oidc' ? (
          <>
            {session.identityPilot && (
              <div className="notice">
                Piloto local com contas fictícias. Use senha e código do Authenticator.
              </div>
            )}
            {new URLSearchParams(location.search).has('loginError') && (
              <div className="notice">
                Não foi possível concluir o login. Após cadastrar o Authenticator, entre novamente
                com senha e código. Se persistir, procure a administração.
              </div>
            )}
            <a className="primary wide" href="/auth/login">
              {session.identityPilot
                ? 'Entrar no piloto com Authenticator'
                : 'Entrar com identidade institucional'}
              <ArrowRight size={17} />
            </a>
            <div className="privacy">
              <ShieldCheck size={18} />
              <p>
                Sua identidade é confirmada no serviço institucional. O acesso aos dados depende do
                vínculo aprovado na PRGD.
              </p>
            </div>
          </>
        ) : (
          <div className="notice">
            <Info size={18} />
            <span>
              O acesso institucional ainda não foi configurado neste ambiente. A equipe responsável
              deve concluir a configuração do serviço de identidade.
            </span>
          </div>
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
