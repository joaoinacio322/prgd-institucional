import { useEffect, useState } from 'react';
import { CalendarDays, Download, MapPin, Ticket } from 'lucide-react';
import { api } from '../api';
import { programTime } from './event-program';
import { ErrorNotice, Modal } from './Interface';
import './registration-ticket.css';

type TicketData = {
  title: string;
  name: string;
  id: string;
  location: string;
  address: string | null;
  cover: string | null;
  days: { startsAt: string; endsAt: string | null }[];
  credential: { code: string; qr: string } | null;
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
    <Modal
      title="Comprovante de inscrição"
      className="registration-ticket-dialog"
      onClose={onClose}
      dismissOnEscape
      confirmOnDirty={false}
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
                <Ticket size={17} aria-hidden="true" /> Ingresso digital
              </p>
              <h3>{ticket.title}</h3>
            </header>
            <div className="registration-ticket-details">
              <div>
                <CalendarDays size={17} aria-hidden="true" />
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
                  <MapPin size={17} aria-hidden="true" />
                  <div>
                    <strong>{ticket.location}</strong>
                    {ticket.address && <small>{ticket.address}</small>}
                  </div>
                </div>
              )}
            </div>
            <div className="registration-ticket-holder">
              <dl>
                <div>
                  <dt>Participante</dt>
                  <dd>{ticket.name}</dd>
                </div>
                <div>
                  <dt>Número da inscrição</dt>
                  <dd>{ticket.id}</dd>
                </div>
              </dl>
              <span className="badge green">Inscrição confirmada</span>
              {ticket.credential && (
                <div className="registration-ticket-credential">
                  <img
                    src={ticket.credential.qr}
                    alt="QR Code do ingresso"
                    width="132"
                    height="132"
                  />
                  <div>
                    <strong>Credencial individual</strong>
                    <p>Apresente o QR Code à organização do evento.</p>
                    <code>{ticket.credential.code}</code>
                  </div>
                </div>
              )}
            </div>
          </article>
          <div className="form-actions registration-ticket-actions">
            <a className="primary" href={path}>
              <Download size={17} aria-hidden="true" /> Exportar PDF
            </a>
          </div>
        </>
      )}
    </Modal>
  );
}
