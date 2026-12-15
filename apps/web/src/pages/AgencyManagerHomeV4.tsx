import { useEffect, useState } from 'react';
import { api } from '../api';
import { Empty, ErrorNotice } from '../components/Interface';
import type { EffectivePermissions } from '../types';
import './portal-views-v4.css';

type AgencyPortalData = {
  organization: { id: string; code: string; name: string };
  permissions: EffectivePermissions;
  sectors: {
    id: string;
    code: string | null;
    name: string;
    responsible_name: string | null;
  }[];
  events: {
    id: string;
    title: string;
    starts_at: string;
    location: string | null;
    visibility: string;
    public_slug: string | null;
    my_receipt_token: string | null;
  }[];
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
}

export default function AgencyManagerHomeV4({
  onNavigate,
}: {
  onNavigate: (view: string, subHash?: string) => void;
}) {
  const [data, setData] = useState<AgencyPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api<AgencyPortalData>('/api/portal/gestor-orgao')
      .then((res) => active && setData(res))
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <p className="v4-pv-sub">Carregando painel do órgão…</p>;
  if (error || !data) return <ErrorNotice message={error || 'Não foi possível carregar o órgão.'} />;

  const org = data.organization;
  const doeEnabled = data.permissions.doe.view;

  return (
    <div className="v4-pv-page">
      <header className="v4-pv-head">
        <div className="v4-pv-head-copy">
          <div className="v4-pv-eyebrow">
            <span className="v4-pv-pill">Gestor de Órgão · Ponto Focal TIC</span>
            <span className="v4-pv-scope-text">Escopo: {org.code}</span>
          </div>
          <h1 className="v4-pv-title">
            {org.code} — {org.name}
          </h1>
          <p className="v4-pv-sub">
            Você visualiza exclusivamente os dados do seu órgão, os setores vinculados à {org.code},
            eventos públicos e eventos restritos atribuídos ao seu órgão.
          </p>
        </div>

        <button type="button" className="v4-pv-btn-primary" onClick={() => onNavigate('orgaos')}>
          <span className="material-symbols-outlined" aria-hidden="true">
            edit
          </span>
          <span>Atualizar ficha da {org.code}</span>
        </button>
      </header>

      <section className="v4-pv-strip" aria-label="Resumo do escopo">
        <div className="v4-pv-strip-pills">
          <span className="v4-pv-pill">Órgão liberado: {org.code}</span>
          <span className="v4-pv-pill">
            {data.sectors.length} {data.sectors.length === 1 ? 'setor vinculado' : 'setores vinculados'}
          </span>
          <span className={`v4-pv-pill${doeEnabled ? '' : ' is-muted'}`}>
            Monitoramento DOE: {doeEnabled ? 'Delegado' : 'Não delegado (padrão)'}
          </span>
        </div>
        <span className="v4-pv-strip-note">
          Outros órgãos e eventos restritos a terceiros ficam ocultos
        </span>
      </section>

      <div className="v4-pv-grid-8-4">
        <section className="v4-pv-col" aria-label="Eventos disponíveis">
          <div className="v4-pv-sec-head">
            <div>
              <h2>Eventos disponíveis para a {org.code}</h2>
              <p>Exibe apenas eventos públicos e eventos restritos onde a {org.code} foi selecionada.</p>
            </div>
            <span className="v4-pv-pill">{data.events.length} visíveis</span>
          </div>

          {!data.events.length ? (
            <Empty>Nenhum evento disponível para o seu órgão no momento.</Empty>
          ) : (
            data.events.map((ev) => {
              const restricted = ev.visibility !== 'all';
              return (
                <article key={ev.id} className={`v4-pv-card${restricted ? ' is-featured' : ''}`}>
                  <div className="v4-pv-card-top">
                    <div className="v4-pv-card-top-left">
                      <span className={`v4-pv-pill${restricted ? ' is-navy' : ''}`}>
                        {restricted ? `Restrito · Atribuído à ${org.code}` : 'Evento Público'}
                      </span>
                      <span className="v4-pv-date">{fmtDate(ev.starts_at)}</span>
                    </div>
                    <span className="v4-pv-open-status">Inscrições abertas</span>
                  </div>

                  <h3 className="v4-pv-card-title">{ev.title}</h3>
                  <p className="v4-pv-card-meta">
                    {ev.location || 'Local informado na programação'} ·{' '}
                    {restricted
                      ? `Evento restrito com participação liberada para ${org.code}.`
                      : 'Aberto a todos os órgãos e servidores estaduais.'}
                  </p>

                  <div className="v4-pv-card-actions">
                    {!restricted && ev.public_slug ? (
                      <a
                        className={restricted ? 'v4-pv-btn-primary' : 'v4-pv-btn-outline'}
                        href={`/eventos/${ev.public_slug}`}
                      >
                        {restricted ? 'Acessar e inscrever equipe' : 'Ver página do evento'}
                      </a>
                    ) : (
                      <button
                        type="button"
                        className={restricted ? 'v4-pv-btn-primary' : 'v4-pv-btn-outline'}
                        onClick={() => onNavigate('eventos')}
                      >
                        {restricted ? 'Acessar e inscrever equipe' : 'Ver página do evento'}
                      </button>
                    )}

                    {ev.my_receipt_token && (
                      <a className="v4-pv-btn-outline" href={`/inscricoes/${ev.my_receipt_token}/comprovante`}>
                        Meu comprovante QR
                      </a>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>

        <aside className="v4-pv-panel" aria-label={`Setores da ${org.code}`}>
          <div className="v4-pv-panel-head">
            <span>Setores da {org.code}</span>
            <span className="v4-pv-panel-badge">
              {data.sectors.length} {data.sectors.length === 1 ? 'setor' : 'setores'}
            </span>
          </div>
          <div className="v4-pv-panel-body">
            {!data.sectors.length ? (
              <Empty>Nenhum setor vinculado ainda.</Empty>
            ) : (
              data.sectors.map((s) => (
                <div key={s.id} className="v4-pv-sector-row">
                  <div className="v4-pv-sector-copy">
                    <strong>
                      {s.name}
                      {s.code ? ` (${s.code})` : ''}
                    </strong>
                    <small className={s.responsible_name ? '' : 'is-warn'}>
                      {s.responsible_name ? `Resp.: ${s.responsible_name}` : 'Sem responsável definido'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="v4-pv-link-btn"
                    onClick={() => onNavigate('setores')}
                  >
                    {s.responsible_name ? 'Gerenciar' : 'Atribuir'}
                  </button>
                </div>
              ))
            )}
            <div className="v4-pv-panel-foot">
              <button
                type="button"
                className="v4-pv-link-btn"
                onClick={() => onNavigate('orgaos')}
              >
                Ver ficha completa da {org.code} →
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
