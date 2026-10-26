import { useEffect, useState } from 'react';
import { api } from '../api';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import { ErrorNotice } from '../components/Interface';
export default function AttendanceLanding({
  eventId,
  name,
  onBack,
  onLogout,
}: {
  eventId: string;
  name: string;
  onBack: () => void;
  onLogout: () => Promise<void>;
}) {
  const [data, setData] = useState<{
      registrationId: string;
      title: string;
      status: string;
    } | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    api<{ registrationId: string; title: string; status: string }>(
      '/api/presenca/' + eventId + '/minha-inscricao',
    )
      .then((r) => active && setData(r))
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [eventId]);
  return (
    <main className="attendance-landing">
      <section className="panel registration-panel">
        <span className="eyebrow">PRESENÇA NO EVENTO</span>
        <h1>Confirme sua participação</h1>
        <p>Olá, {name}. Use o código de seis dígitos exibido na apresentação.</p>
        <ErrorNotice message={error} />
        {!data && !error && <p role="status">Localizando sua inscrição…</p>}
        {data && (
          <>
            <h2>{data.title}</h2>
            {data.status === 'confirmed' ? (
              <AttendanceConfirmation registrationId={data.registrationId} />
            ) : (
              <p className="notice">Sua inscrição neste evento está cancelada.</p>
            )}
          </>
        )}
        <div className="membership-actions">
          <button className="secondary" onClick={onBack}>
            Voltar ao sistema
          </button>
          <button className="text-button" onClick={() => void onLogout()}>
            Sair e usar outra conta
          </button>
        </div>
      </section>
    </main>
  );
}
