import { useEffect, useState } from 'react';
import { api } from '../api';
import { programTime } from './event-program';
import { ErrorNotice } from './Interface';
import V4Dialog from './V4Dialog';
import './registration-ticket.css';

type TicketData = {
  title: string;
  name: string;
  id: string;
  location: string;
  address: string | null;
  cover: string | null;
  days: { startsAt: string; endsAt: string | null }[];
  credential: { code: string; qr: string };
};

const dateLabel = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  dateStyle: 'long',
});

export default function RegistrationTicket({
  path,
  onClose,
}: {
  path: string;
  onClose: () => void;
}) {
  const [ticket, setTicket] = useState<TicketData>();
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api<TicketData>(path + '/dados').then(
      (data) => {
        if (active) setTicket(data);
      },
      (cause: Error) => {
        if (active) setError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, [path]);

  return (
    <V4Dialog
      title="Comprovante de inscrição"
      icon="confirmation_number"
      size="md"
      dismissOnEscape
      onClose={onClose}
    >
      <ErrorNotice message={error} />
      {!error && !ticket && <p role="status">Carregando ingresso digital…</p>}
      {ticket && (
        <>
          <article className="registration-ticket" aria-label="Ingresso digital">
            {ticket.cover && (
              <img className="registration-ticket-cover" src={ticket.cover} alt="" />
            )}
            <header className="registration-ticket-heading">
              <p>
                <span className="material-symbols-outlined" style={{ fontSize: '18px' }} aria-hidden="true">
                  confirmation_number
                </span>{' '}
                Ingresso digital
              </p>
              <h3>{ticket.title}</h3>
            </header>
            <div className="registration-ticket-details">
              <div>
                <span className="material-symbols-outlined" style={{ fontSize: '18px' }} aria-hidden="true">
                  calendar_month
                </span>
                <div>
                  <ul aria-label="Datas do evento">
                    {ticket.days.map(({ startsAt, endsAt }) => (
                      <li key={startsAt}>
                        {dateLabel.format(new Date(startsAt))} · {programTime(startsAt)}
                        {endsAt && ' até ' + programTime(endsAt)}
                      </li>
                    ))}
                  </ul>
                  <small>Horário de Recife</small>
                </div>
              </div>
              {ticket.location && (
                <div>
                  <span className="material-symbols-outlined" style={{ fontSize: '18px' }} aria-hidden="true">
                    location_on
                  </span>
                  <div>
                    <strong>{ticket.location}</strong>
                    {ticket.address && <small>{ticket.address}</small>}
                  </div>
                </div>
              )}
            </div>
            <div className="registration-ticket-holder">
              <div className="registration-ticket-person">
                <span className="registration-ticket-label">Titular</span>
                <strong>{ticket.name}</strong>
                <span className="registration-ticket-confirmed">Inscrição confirmada</span>
              </div>
              <div className="registration-ticket-credential">
                <img
                  src={ticket.credential.qr}
                  alt="QR Code do ingresso"
                  width="168"
                  height="168"
                />
                <div>
                  <span className="registration-ticket-label">Nº da inscrição</span>
                  <span className="registration-ticket-id">{ticket.id}</span>
                  <span className="registration-ticket-label">Código do ingresso</span>
                  <code>{ticket.credential.code}</code>
                </div>
              </div>
            </div>
          </article>
          <div className="v4-dialog-actions">
            <a className="v4-btn-secondary" href={`/inscricoes/${ticket.id}/comprovante`}>
              Abrir página do comprovante
            </a>
            <a className="v4-btn-primary" href={path}>
              <span className="material-symbols-outlined" aria-hidden="true">
                download
              </span>
              <span>Exportar PDF</span>
            </a>
          </div>
        </>
      )}
    </V4Dialog>
  );
}
