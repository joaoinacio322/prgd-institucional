import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Empty, ErrorNotice, Success } from '../components/Interface';
import { PhoneInput } from '../components/LocalizedInputs';
import type { EffectivePermissions } from '../types';
import './portal-views-v4.css';

type SectorPortalData = {
  sector: {
    id: string;
    code: string;
    name: string;
    responsibleName: string;
    responsiblePhone: string;
    responsibleEmail: string;
    organizationId: string;
    organizationCode: string;
    organizationName: string;
  };
  permissions: EffectivePermissions;
  events: {
    id: string;
    title: string;
    starts_at: string;
    location: string | null;
    visibility: string;
    public_slug: string | null;
  }[];
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
}

export default function SectorManagerHomeV4({
  onNavigate,
}: {
  onNavigate: (view: string) => void;
}) {
  const [data, setData] = useState<SectorPortalData | null>(null);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    api<SectorPortalData>('/api/portal/gestor-setor')
      .then((res) => {
        if (!active) return;
        setData(res);
        setPhone(res.sector.responsiblePhone || '');
        setEmail(res.sector.responsibleEmail || '');
      })
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!data || saving) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api(
        '/api/portal/meu-setor',
        {
          sectorId: data.sector.id,
          responsiblePhone: phone.trim(),
          responsibleEmail: email.trim(),
        },
        'PUT',
      );
      setSuccess('Alterações do setor salvas com sucesso.');
    } catch (err) {
      setError((err as Error).message || 'Não foi possível salvar os dados do setor.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="v4-pv-sub">Carregando dados do setor…</p>;
  if (error && !data) return <ErrorNotice message={error} />;
  if (!data) return null;

  const s = data.sector;
  const doeEnabled = data.permissions.doe.view;

  return (
    <div className="v4-pv-page">
      <header className="v4-pv-head">
        <div className="v4-pv-head-copy">
          <div className="v4-pv-eyebrow">
            <span className="v4-pv-pill">Gestor de Setor · Ponto Focal</span>
            <span className="v4-pv-scope-text">
              Escopo: Somente meu setor ({s.code || 'SETOR'} · {s.organizationCode})
            </span>
          </div>
          <h1 className="v4-pv-title">
            {s.name}
            {s.code ? ` (${s.code})` : ''}
          </h1>
          <p className="v4-pv-sub">
            Acesso restrito ao seu setor de lotação, aos eventos públicos e aos eventos atribuídos ao
            seu órgão.
          </p>
        </div>

        <span className={`v4-pv-pill${doeEnabled ? '' : ' is-muted'}`}>
          Monitoramento DOE: {doeEnabled ? 'Delegado' : 'Não delegado'}
        </span>
      </header>

      <ErrorNotice message={error} />
      <Success message={success} />

      <div className="v4-pv-grid-7-5">
        <form className="v4-pv-card" onSubmit={handleSave}>
          <div className="v4-pv-card-top">
            <div>
              <h2 style={{ margin: 0, fontSize: '16.5px' }}>Dados do meu setor</h2>
              <p className="v4-pv-card-meta">
                Você pode atualizar contatos e informações operacionais de {s.code || s.name}.
              </p>
            </div>
            <span className="v4-pv-pill">{s.organizationCode} · Ativo</span>
          </div>

          <div className="v4-pv-form-grid">
            <div className="v4-pv-field is-full">
              <label htmlFor="sm-name">Nome do setor</label>
              <input
                id="sm-name"
                value={s.code ? `${s.name} (${s.code})` : s.name}
                readOnly
              />
            </div>

            <div className="v4-pv-field">
              <label htmlFor="sm-resp">Responsável pelo setor</label>
              <input id="sm-resp" value={s.responsibleName} readOnly />
            </div>

            <div className="v4-pv-field">
              <label htmlFor="sm-phone">Ramal / WhatsApp do setor</label>
              <PhoneInput
                id="sm-phone"
                name="responsiblePhone"
                value={phone}
                onValueChange={setPhone}
                placeholder="(81) 3183-0000"
              />
            </div>

            <div className="v4-pv-field is-full">
              <label htmlFor="sm-email">E-mail de contato do setor</label>
              <input
                id="sm-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="setor@orgao.pe.gov.br"
              />
            </div>
          </div>

          <div className="v4-pv-card-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="v4-pv-btn-primary" disabled={saving}>
              <span className="material-symbols-outlined" aria-hidden="true">
                save
              </span>
              <span>{saving ? 'Salvando…' : 'Salvar alterações do setor'}</span>
            </button>
          </div>
        </form>

        <section className="v4-pv-card" aria-label="Eventos públicos e atribuídos">
          <h2 style={{ margin: 0, fontSize: '16.5px' }}>Eventos públicos e atribuídos</h2>

          {!data.events.length ? (
            <Empty>Nenhum evento disponível no momento.</Empty>
          ) : (
            <div className="v4-pv-col">
              {data.events.map((ev) => {
                const restricted = ev.visibility !== 'all';
                return (
                  <article key={ev.id} className="v4-pv-sector-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px' }}>
                    <div className="v4-pv-card-top">
                      <span className={`v4-pv-pill${restricted ? ' is-navy' : ''}`}>
                        {restricted ? `Restrito · ${s.organizationCode} selecionada` : 'Público'}
                      </span>
                      <span className="v4-pv-date">{fmtDate(ev.starts_at)}</span>
                    </div>
                    <strong style={{ fontSize: '14.5px' }}>{ev.title}</strong>
                    {!restricted && ev.public_slug ? (
                      <a className="v4-pv-link-btn" style={{ paddingLeft: 0 }} href={`/eventos/${ev.public_slug}`}>
                        Ver evento e inscrever-se →
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="v4-pv-link-btn"
                        style={{ paddingLeft: 0, textAlign: 'left' }}
                        onClick={() => onNavigate('eventos')}
                      >
                        Ver evento e inscrever-se →
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
