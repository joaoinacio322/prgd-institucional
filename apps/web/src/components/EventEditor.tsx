import { DateInput } from './LocalizedInputs';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  FileText,
  Globe,
  Image as ImageIcon,
  Lock,
  MapPin,
  ScanLine,
  Ticket,
  Users,
} from 'lucide-react';
import { api, catalogItems } from '../api';
import type { Context, Organization, Sector, Event, AccessProfile } from '../types';
import { Modal, Form, inputValue, ErrorNotice } from './Interface';
import { profileLabels } from './AccessProfiles';
import { prepareEventCover } from './event-cover';
import EventShowcaseFields, { emptyShowcase } from './EventShowcaseFields';
import ShowcaseBackgroundField from './ShowcaseBackgroundField';
import { sectorOptions } from './event-sector-options';
type Record = Event & {
  version: number;
  responsible_id: string;
  organization_ids: string[];
  organization_quotas: { organizationId: string; capacity: number }[];
  sector_ids: string[];
  job_titles: string[];
  eligible_profiles: AccessProfile[];
};
type VenueOption = {
  id: string;
  name: string;
  space: string;
  address: string | null;
  address_number: string | null;
  address_reference: string | null;
  postal_code: string | null;
  neighborhood: string | null;
  municipality: string | null;
  state: string | null;
  capacity: number | null;
};
function eventDateTime(value?: string | null) {
  return value
    ? new Date(value).toLocaleString('sv-SE', { timeZone: 'America/Recife' }).replace(' ', 'T')
    : '';
}
type DayFields = { date: string; start: string; end: string };
const localTime = (value?: string | null) => eventDateTime(value).slice(11, 16);
function extraDaysFor(event: Event | null): DayFields[] {
  if (event?.day_schedule)
    return event.day_schedule.slice(1).map(({ startsAt, endsAt }) => ({
      date: eventDateTime(startsAt).slice(0, 10),
      start: localTime(startsAt),
      end: localTime(endsAt),
    }));
  return (event?.additional_days ?? []).map((date) => ({
    date,
    start: localTime(event?.starts_at),
    end: '',
  }));
}
function mainEndFor(event: Event | null) {
  if (event?.day_schedule) return localTime(event.day_schedule[0]?.endsAt);
  if (
    !event?.additional_days?.length &&
    eventDateTime(event?.starts_at).slice(0, 10) === eventDateTime(event?.ends_at).slice(0, 10)
  )
    return localTime(event?.ends_at);
  return '';
}
const toRecifeInstant = (date: string, time: string) =>
  new Date(date + 'T' + time + ':00-03:00').toISOString();
function revealInvalidSection(event: FormEvent<HTMLDetailsElement>) {
  event.currentTarget.open = true;
}

function SectorCheckbox({
  name,
  ids,
  selected,
  onChange,
}: {
  name: string;
  ids: string[];
  selected: string[];
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null),
    count = ids.filter((id) => selected.includes(id)).length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && count < ids.length;
  }, [count, ids.length]);
  return (
    <label>
      <input
        ref={ref}
        aria-label={name}
        type="checkbox"
        checked={count === ids.length}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {name}
        {count > 0 && count < ids.length && (
          <small>
            Seleção parcial: {count} de {ids.length} órgãos escolhidos
          </small>
        )}
      </span>
    </label>
  );
}
export default function EventEditor({
  id,
  ctx,
  onClose,
  onSaved,
}: {
  id?: string;
  ctx: Context;
  onClose: () => void;
  onSaved: (message: string, eventId: string) => void;
}) {
  const [record, setRecord] = useState<Record | null>(null),
    [organizations, setOrganizations] = useState<Organization[]>([]),
    [sectors, setSectors] = useState<Sector[]>([]),
    [audience, setAudience] = useState<string | null>(null),
    [orgIds, setOrgIds] = useState<string[]>([]),
    [quotaEnabled, setQuotaEnabled] = useState(false),
    [quotaByOrg, setQuotaByOrg] = useState<{ [organizationId: string]: string }>({}),
    [capacity, setCapacity] = useState(''),
    [sectorIds, setSectorIds] = useState<string[]>([]),
    [profiles, setProfiles] = useState<AccessProfile[]>([]),
    [orgSearch, setOrgSearch] = useState(''),
    [sectorSearch, setSectorSearch] = useState(''),
    [jobs, setJobs] = useState(''),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [venueId, setVenueId] = useState('');
  const [refreshVenueAddress, setRefreshVenueAddress] = useState(false);
  const [manualLocation, setManualLocation] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [showcase, setShowcase] = useState(emptyShowcase);
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [publishShowcase, setPublishShowcase] = useState(false);
  const [uploadingShowcase, setUploadingShowcase] = useState(false);
  const [eventFormat, setEventFormat] = useState<NonNullable<Event['event_format']> | ''>(
    'presencial',
  );
  const [ticketCheckInEnabled, setTicketCheckInEnabled] = useState(false);
  const [rotatingAttendanceEnabled, setRotatingAttendanceEnabled] = useState(false);
  const [choosing, setChoosing] = useState(!id);
  const choiceHeading = useRef<HTMLHeadingElement>(null);
  const formHeading = useRef<HTMLHeadingElement>(null);
  const [additionalDays, setAdditionalDays] = useState<DayFields[]>([]);
  const [cover, setCover] = useState<string | null>(null);
  const [preparingCover, setPreparingCover] = useState(false);
  const [quotaForAll, setQuotaForAll] = useState('');
  const [confirmCapacity, setConfirmCapacity] = useState<{
    form: FormData;
    publish: boolean;
  } | null>(null);
  const capacityInput = useRef<HTMLInputElement>(null);
  const eventDetails = useRef<HTMLDetailsElement>(null);
  const quotaDetails = useRef<HTMLDetailsElement>(null);
  const organizationDetails = useRef<HTMLDetailsElement>(null);
  const audienceProfiles: AccessProfile[] = ['nsi_manager', 'grgd', 'admin'];
  if (record?.eligible_profiles?.includes('sector_manager'))
    audienceProfiles.push('sector_manager');
  const chosenVenue =
    eventFormat === 'online' ? undefined : venues.find((venue) => venue.id === venueId);
  const exceedsVenue =
    chosenVenue?.capacity != null && capacity !== '' && Number(capacity) > chosenVenue.capacity;
  const quotaTotal = orgIds.reduce((sum, org) => sum + Number(quotaByOrg[org] || 0), 0);
  const validQuotaForAll = /^[1-9]\d*$/.test(quotaForAll) && Number(quotaForAll) <= 10000;
  const catalogAddress = chosenVenue
    ? [
        [chosenVenue.address, chosenVenue.address_number].filter(Boolean).join(', '),
        chosenVenue.neighborhood,
        [chosenVenue.municipality, chosenVenue.state].filter(Boolean).join(' - '),
        chosenVenue.postal_code?.replace(/^(\d{5})(\d{3})$/, '$1-$2'),
        chosenVenue.address_reference,
      ]
        .filter(Boolean)
        .join(' · ') || null
    : null;
  const sameVenue = Boolean(venueId && venueId === record?.venue_id);
  const catalogAddressChanged =
    sameVenue && chosenVenue && catalogAddress !== (record?.venue_address ?? null);
  const displayedAddress =
    sameVenue && !refreshVenueAddress ? record?.venue_address : catalogAddress;
  const publicLocation =
    eventFormat === 'online'
      ? 'Evento online'
      : chosenVenue
        ? chosenVenue.name === chosenVenue.space
          ? chosenVenue.name
          : chosenVenue.name + ' — ' + chosenVenue.space
        : venueId
          ? (record?.location ?? '')
          : manualLocation.trim();
  const publicAddress =
    eventFormat === 'online'
      ? null
      : venueId
        ? (displayedAddress ?? null)
        : manualAddress.trim() || null;
  const clearMarker = () =>
    setShowcase((previous) => (previous.map ? { ...previous, map: null } : previous));
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      catalogItems<Organization>('/api/orgaos'),
      catalogItems<Sector>('/api/setores'),
      catalogItems<VenueOption>('/api/locais'),
      id ? api<Record>('/api/eventos/' + id + '/edicao') : Promise.resolve(null),
    ])
      .then(([o, s, v, e]) => {
        if (!active) return;
        setOrganizations(o);
        setSectors(s);
        const savedEvent = id ? (e as Record | null) : null;
        setRecord(savedEvent);
        setVenues(v);
        setVenueId(savedEvent?.venue_id ?? '');
        setRefreshVenueAddress(false);
        setManualLocation(savedEvent?.venue_id ? '' : (savedEvent?.location ?? ''));
        setManualAddress(savedEvent?.venue_id ? '' : (savedEvent?.venue_address ?? ''));
        setEventFormat(savedEvent ? (savedEvent.event_format ?? '') : 'presencial');
        setTicketCheckInEnabled(savedEvent?.ticket_check_in_enabled ?? false);
        setRotatingAttendanceEnabled(
          savedEvent ? (savedEvent.rotating_attendance_enabled ?? true) : false,
        );
        setAdditionalDays(extraDaysFor(savedEvent));
        setCover(savedEvent?.cover_image ?? null);
        if (savedEvent) setAudience(savedEvent.audience);
        setOrgIds(savedEvent?.organization_ids || []);
        setQuotaEnabled(savedEvent?.organization_quota_enabled ?? false);
        setQuotaByOrg(
          Object.fromEntries(
            (savedEvent?.organization_quotas || []).map((q) => [
              q.organizationId,
              String(q.capacity),
            ]),
          ),
        );
        setCapacity(savedEvent?.capacity == null ? '' : String(savedEvent.capacity));
        setSectorIds(savedEvent?.sector_ids || []);
        setProfiles(savedEvent?.eligible_profiles || []);
        setJobs(savedEvent?.job_titles.join('\n') || '');
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);
  useEffect(() => {
    if (!id && audience)
      (choosing ? choiceHeading : formHeading).current?.focus({ preventScroll: true });
  }, [id, audience, choosing, loading]);
  function chooseAudience(value: string) {
    setAudience(value);
    if (value === 'all') setQuotaEnabled(false);
  }
  function updateDay(index: number, field: keyof DayFields, value: string) {
    setAdditionalDays((old) =>
      old.map((day, i) => (i === index ? { ...day, [field]: value } : day)),
    );
  }
  function chooseOrganizations(ids: string[]) {
    setOrgIds(ids);
    setSectorIds((old) =>
      old.filter((id) => sectors.some((s) => s.id === id && ids.includes(s.organization_id))),
    );
  }
  function correctCapacity() {
    const locationSection = capacityInput.current?.closest('details');
    if (locationSection) locationSection.open = true;
    setConfirmCapacity(null);
    requestAnimationFrame(() => capacityInput.current?.focus());
  }
  async function save(form: FormData, publish = false, capacityConfirmed = false) {
    if (!audience || choosing || busy || loading || preparingCover) return;
    if (!inputValue(form, 'title') || !inputValue(form, 'description')) {
      if (eventDetails.current) eventDetails.current.open = true;
      setError('Informe título e descrição para criar ou publicar o evento.');
      return;
    }
    if (audience === 'restricted' && !orgIds.length) {
      if (organizationDetails.current) organizationDetails.current.open = true;
      setError('Selecione ao menos um órgão do público restrito.');
      return;
    }
    if (
      quotaEnabled &&
      (audience !== 'restricted' ||
        orgIds.some((org) => !/^[1-9]\d*$/.test(quotaByOrg[org] || '')) ||
        (capacity !== '' && quotaTotal > Number(capacity)))
    ) {
      if (quotaDetails.current) quotaDetails.current.open = true;
      setError('Informe uma cota positiva para cada órgão sem ultrapassar a capacidade total.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const date = inputValue(form, 'eventDate');
      const start = inputValue(form, 'eventTime');
      const end = inputValue(form, 'eventEndTime');
      const eventStart = date + 'T' + start;
      const sameStart = !!record && eventDateTime(record.starts_at).slice(0, 16) === eventStart;
      const startsAt = sameStart && record ? record.starts_at : toRecifeInstant(date, start);
      if (
        additionalDays.some((day) => !day.date || day.date <= date) ||
        new Set(additionalDays.map((day) => day.date)).size !== additionalDays.length
      ) {
        if (eventDetails.current) eventDetails.current.open = true;
        setError('Escolha dias adicionais diferentes e posteriores à primeira data.');
        return;
      }
      if ((end && end <= start) || additionalDays.some((day) => day.end && day.end <= day.start)) {
        if (eventDetails.current) eventDetails.current.open = true;
        setError('A hora final precisa ser posterior à hora inicial de cada dia.');
        return;
      }
      if (exceedsVenue && !capacityConfirmed) {
        setConfirmCapacity({ form, publish });
        return;
      }
      const sortedDays = [...additionalDays].sort((a, b) => a.date.localeCompare(b.date));
      const unchanged =
        sameStart &&
        end === mainEndFor(record) &&
        JSON.stringify(sortedDays) === JSON.stringify(extraDaysFor(record));
      const daySchedule = unchanged
        ? undefined
        : [
            { startsAt, endsAt: end ? toRecifeInstant(date, end) : null },
            ...sortedDays.map((day) => ({
              startsAt: toRecifeInstant(day.date, day.start),
              endsAt: day.end ? toRecifeInstant(day.date, day.end) : null,
            })),
          ];
      const dateSetting = (name: string, fallback: string, previous?: string) => {
        const input = inputValue(form, name);
        if (!input) return fallback;
        if (previous && input === eventDateTime(previous).slice(0, 16)) return previous;
        return new Date(input + ':00-03:00').toISOString();
      };
      const data = {
        title: inputValue(form, 'title'),
        description: inputValue(form, 'description'),
        startsAt,
        daySchedule,
        coverImage: cover,
        venueId: eventFormat === 'online' ? null : venueId || null,
        refreshVenueAddress:
          (eventFormat !== 'online' && sameVenue && refreshVenueAddress) || undefined,
        eventFormat: eventFormat || undefined,
        ticketCheckInEnabled,
        rotatingAttendanceEnabled,
        registrationOpensAt: dateSetting(
          'opensAt',
          new Date().toISOString(),
          record?.registration_opens_at,
        ),
        registrationClosesAt: dateSetting('closesAt', startsAt, record?.registration_closes_at),
        location: inputValue(form, 'location'),
        venueAddress: publicAddress,
        ...(!id && audience === 'all' && (showcase !== emptyShowcase || publishShowcase)
          ? {
              showcase: { draft: showcase, publish: publish && publishShowcase },
            }
          : {}),
        capacity: inputValue(form, 'capacity') === '' ? null : Number(inputValue(form, 'capacity')),
        organizationQuotaEnabled: quotaEnabled,
        organizationQuotas: quotaEnabled
          ? orgIds.map((organizationId) => ({
              organizationId,
              capacity: Number(quotaByOrg[organizationId]),
            }))
          : [],
        responsibleId: record?.responsible_id || ctx.personId,
        status:
          id && record?.status !== 'draft'
            ? inputValue(form, 'status')
            : publish
              ? 'open'
              : 'draft',
        audience,
        organizationIds: audience === 'restricted' ? orgIds : [],
        sectorIds: audience === 'restricted' ? sectorIds : [],
        eligibleProfiles: audience === 'restricted' ? profiles : [],
        jobTitles:
          audience === 'restricted'
            ? jobs
                .split('\n')
                .map((j) => j.trim())
                .filter(Boolean)
            : [],
      };
      const { status: _status, ...publication } = data;
      let savedId = id;
      if (id && record?.status === 'draft') {
        await api(
          '/api/eventos/' + id + (publish ? '/publicar' : '/editar'),
          publish
            ? { expectedVersion: record.version, data: publication }
            : {
                expectedVersion: record.version,
                reason: 'Preparação do evento não publicado',
                data,
              },
        );
      } else if (id) {
        await api('/api/eventos/' + id + '/editar', {
          expectedVersion: record!.version,
          reason: inputValue(form, 'reason'),
          data,
        });
      } else {
        savedId = (
          await api<{ id: string }>(
            publish ? '/api/eventos/publicar' : '/api/eventos',
            publish ? publication : data,
          )
        ).id;
      }
      setDirty(false);
      onSaved(
        publish
          ? 'Evento publicado para o público definido.'
          : id && record?.status !== 'draft'
            ? 'Evento atualizado. As inscrições existentes e o histórico foram preservados.'
            : id
              ? 'Evento atualizado, ainda não publicado.'
              : 'Evento criado, ainda não publicado.',
        savedId!,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const [dirty, setDirty] = useState(false);
  const [activeSection, setActiveSection] = useState('basics');
  useEffect(() => {
    if (!dirty && !busy) return;
    const editingUrl = location.pathname + location.search + location.hash;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const confirmHistory = (event: PopStateEvent) => {
      if (location.pathname + location.search + location.hash === editingUrl) return;
      if (!busy && window.confirm('Sair e descartar as alterações?')) return;
      history.pushState(null, '', editingUrl);
      event.stopImmediatePropagation();
    };
    const confirmNavigation = (event: MouseEvent) => {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        !target.closest(
          '.workspace-navigation button:not(.nav-group-toggle), .workspace-brand, .event-organizer-menu nav button:not([aria-current="page"]), .event-organizer-back',
        )
      )
        return;
      if (!busy && window.confirm('Sair e descartar as alterações?')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('popstate', confirmHistory, true);
    document.addEventListener('click', confirmNavigation, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('popstate', confirmHistory, true);
      document.removeEventListener('click', confirmNavigation, true);
    };
  }, [dirty, busy]);
  const sections = [
    ['basics', 'Informações básicas', FileText],
    ['audience', 'Público', Users],
    ['location', 'Formato e local', MapPin],
    ['schedule', 'Data e horário', CalendarDays],
    ['registration', 'Inscrições', Ticket],
    ['credentialing', 'Credenciamento', ScanLine],
    ['identity', 'Identidade visual', ImageIcon],
  ] as const;
  const formSections =
    !id && audience === 'all'
      ? [...sections, ['showcase', 'Página do evento', Globe] as const]
      : sections;
  const options = sectorOptions(organizations, sectors, orgIds);
  return (
    <section
      className={
        'event-editor-page ' + (id ? 'is-editing' : choosing ? 'is-choosing' : 'is-creating')
      }
      aria-label={id ? 'Editar evento' : 'Criar evento'}
      onChangeCapture={() => setDirty(true)}
    >
      <header className="event-editor-title">
        {id ? <h2>Editar evento</h2> : <h1>Criar evento</h1>}
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            if (!dirty || window.confirm('Sair e descartar as alterações?')) onClose();
          }}
        >
          <ArrowLeft size={17} aria-hidden="true" /> Voltar
        </button>
      </header>
      {!choosing && audience && (
        <nav className="event-editor-navigation" aria-label="Seções do formulário">
          {formSections.map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              className="text-button"
              aria-current={activeSection === key ? 'location' : undefined}
              onClick={() => {
                setActiveSection(key);
                const section = document.getElementById('event-form-' + key);
                if (section instanceof HTMLDetailsElement) section.open = true;
                section?.focus();
                section?.scrollIntoView({ block: 'start' });
              }}
            >
              <Icon size={17} aria-hidden="true" /> {label}
            </button>
          ))}
        </nav>
      )}
      <ErrorNotice message={error} />
      {choosing && (
        <div className="event-choice organizer-event-choice">
          <h3 ref={choiceHeading} tabIndex={-1}>
            Qual é o tipo de evento?
          </h3>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              chooseAudience('all');
              setChoosing(false);
            }}
          >
            <Globe size={20} aria-hidden="true" />
            <span>
              <strong>Público</strong>
              <small>Para todos os usuários autenticados</small>
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              chooseAudience('restricted');
              setChoosing(false);
            }}
          >
            <Lock size={20} aria-hidden="true" />
            <span>
              <strong>Privado</strong>
              <small>Para o público selecionado</small>
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      {!id && !choosing && !loading && audience && (
        <div className="event-editor-heading">
          <button
            type="button"
            className="text-button"
            disabled={busy || preparingCover || uploadingShowcase}
            onClick={() => {
              setError('');
              setChoosing(true);
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" /> Voltar à escolha
          </button>
          <h3 ref={formHeading} tabIndex={-1}>
            Evento {audience === 'all' ? 'público' : 'privado'}
          </h3>
        </div>
      )}
      {!choosing && loading ? (
        <p role="status">Carregando dados do evento…</p>
      ) : (
        !loading &&
        audience &&
        (!id || record) && (
          <Form
            key={record?.version || 'new'}
            hidden={choosing}
            busy={busy || preparingCover || uploadingShowcase}
            onSubmit={save}
            submitLabel={id ? 'Salvar alterações' : 'Criar evento'}
            hideSubmit={!id || record?.status === 'draft'}
          >
            <details
              className="event-editor-options"
              id="event-form-basics"
              tabIndex={-1}
              ref={eventDetails}
              open
              onInvalidCapture={revealInvalidSection}
            >
              <summary>
                <span>
                  <FileText size={20} aria-hidden="true" />
                  Dados do evento
                </span>
                <ChevronDown size={19} aria-hidden="true" />
              </summary>
              <label>
                Título
                <input name="title" maxLength={180} required defaultValue={record?.title || ''} />
              </label>
              <label>
                Descrição
                <textarea
                  rows={2}
                  name="description"
                  maxLength={3000}
                  required
                  defaultValue={record?.description || ''}
                />
              </label>
            </details>
            <section id="event-form-audience" tabIndex={-1} className="event-editor-options">
              <h3>
                <Users size={20} aria-hidden="true" /> Público
              </h3>
              {!id && (
                <p>
                  {audience === 'all'
                    ? 'Para usuários autenticados no PRGD.'
                    : 'Escolha os órgãos que poderão participar.'}
                </p>
              )}
              {id && (
                <label>
                  Público
                  <select
                    aria-label="Público"
                    value={audience}
                    onChange={(e) => chooseAudience(e.target.value)}
                  >
                    <option value="all">Público — usuários autenticados</option>
                    <option value="restricted">Privado — por órgão, setor, cargo ou perfil</option>
                  </select>
                </label>
              )}
              {audience === 'restricted' && (
                <>
                  <details className="event-editor-options" ref={organizationDetails}>
                    <summary>
                      <span>Órgãos elegíveis{orgIds.length > 0 && ` (${orgIds.length})`}</span>
                      <ChevronDown size={20} aria-hidden="true" />
                    </summary>
                    <input
                      type="search"
                      aria-label="Buscar órgãos do público"
                      placeholder="Buscar por sigla ou nome"
                      value={orgSearch}
                      onChange={(e) => setOrgSearch(e.target.value)}
                    />
                    <div className="membership-actions">
                      <button
                        type="button"
                        className="text-button"
                        data-form-change
                        onClick={() => chooseOrganizations(organizations.map((o) => o.id))}
                      >
                        Marcar todos os órgãos
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        data-form-change
                        onClick={() => chooseOrganizations([])}
                      >
                        Desmarcar todos os órgãos
                      </button>
                    </div>
                    <p className="field-help">
                      As ações abrangem todos os órgãos ativos, inclusive os que estão fora da
                      busca.
                    </p>
                    <div className="audience-options">
                      {organizations
                        .filter((o) =>
                          (o.code + ' ' + o.name)
                            .toLocaleLowerCase()
                            .includes(orgSearch.toLocaleLowerCase()),
                        )
                        .map((o) => (
                          <label key={o.id}>
                            <input
                              type="checkbox"
                              checked={orgIds.includes(o.id)}
                              onChange={(e) =>
                                chooseOrganizations(
                                  e.target.checked
                                    ? [...orgIds, o.id]
                                    : orgIds.filter((id) => id !== o.id),
                                )
                              }
                            />
                            <span>
                              <strong>{o.code}</strong> · {o.name}
                            </span>
                          </label>
                        ))}
                    </div>
                    <small>{orgIds.length} órgão(s) selecionado(s). Selecione ao menos um.</small>
                  </details>
                  <details
                    className="event-editor-options"
                    ref={quotaDetails}
                    onInvalidCapture={revealInvalidSection}
                  >
                    <summary>
                      Limitar vagas por órgão
                      <ChevronDown size={20} aria-hidden="true" />
                    </summary>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={quotaEnabled}
                        onChange={(e) => setQuotaEnabled(e.target.checked)}
                      />
                      Ativar limite de vagas por órgão
                    </label>
                    {quotaEnabled && (
                      <fieldset className="lookup-field">
                        <legend>Vagas destinadas aos órgãos</legend>
                        <p className="field-help">
                          Defina as vagas dos órgãos selecionados. Cada gestor de TIC libera as
                          vagas do seu órgão para os setores.
                        </p>
                        <div className="quota-fill-all">
                          <label>
                            Vagas por órgão
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={5}
                              value={quotaForAll}
                              onChange={(e) => setQuotaForAll(e.target.value)}
                            />
                          </label>
                          <button
                            type="button"
                            className="secondary"
                            data-form-change
                            disabled={!orgIds.length || !validQuotaForAll}
                            onClick={() =>
                              setQuotaByOrg((previous) => ({
                                ...previous,
                                ...Object.fromEntries(orgIds.map((org) => [org, quotaForAll])),
                              }))
                            }
                          >
                            Aplicar aos selecionados
                          </button>
                        </div>
                        <div className="quota-list">
                          {organizations
                            .filter((o) => orgIds.includes(o.id))
                            .map((o) => (
                              <label key={o.id}>
                                {o.code} · {o.name}
                                <input
                                  type="number"
                                  aria-label={'Vagas para ' + o.code}
                                  min={1}
                                  max={10000}
                                  required
                                  value={quotaByOrg[o.id] || ''}
                                  onChange={(e) =>
                                    setQuotaByOrg((previous) => ({
                                      ...previous,
                                      [o.id]: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                            ))}
                        </div>
                        <small>
                          {quotaTotal}
                          {capacity !== '' && ` de ${capacity}`} vagas distribuídas.
                        </small>
                      </fieldset>
                    )}
                  </details>
                  <details className="event-editor-options">
                    <summary>
                      Setores, perfis e cargos (opcional)
                      <ChevronDown size={20} aria-hidden="true" />
                    </summary>
                    <fieldset className="lookup-field">
                      <legend>Setores elegíveis (opcional)</legend>
                      <p className="field-help">
                        Sem seleção, permite todos os setores dos órgãos escolhidos. Setores
                        presentes em todos os órgãos ativos aparecem uma vez; a seleção mantém os
                        cadastros próprios de cada órgão.
                      </p>
                      <input
                        type="search"
                        aria-label="Buscar setores do público"
                        placeholder="Buscar setor ou órgão"
                        value={sectorSearch}
                        onChange={(e) => setSectorSearch(e.target.value)}
                      />
                      <div className="audience-options">
                        {options
                          .filter((o) =>
                            o.name.toLocaleLowerCase().includes(sectorSearch.toLocaleLowerCase()),
                          )
                          .map((o) => (
                            <SectorCheckbox
                              key={o.key}
                              name={o.name}
                              ids={o.ids}
                              selected={sectorIds}
                              onChange={(checked) =>
                                setSectorIds((old) =>
                                  checked
                                    ? [...new Set([...old, ...o.ids])]
                                    : old.filter((id) => !o.ids.includes(id)),
                                )
                              }
                            />
                          ))}
                        {!options.length && (
                          <p className="field-help">
                            Selecione os órgãos. Os setores precisam estar cadastrados.
                          </p>
                        )}
                      </div>
                      <small>{sectorIds.length} cadastro(s) de setor selecionado(s).</small>
                    </fieldset>
                    <fieldset className="lookup-field">
                      <legend>Perfis elegíveis (opcional)</legend>
                      <p className="field-help">
                        Sem seleção, permite os colaboradores elegíveis por órgão, setor e cargo. Ao
                        selecionar perfis, somente pessoas com o acesso aprovado e válido escolhido
                        poderão participar. Usuários comuns continuam na área de eventos públicos.
                      </p>
                      <div className="audience-options">
                        {audienceProfiles.map((p) => (
                          <label key={p}>
                            <input
                              type="checkbox"
                              checked={profiles.includes(p)}
                              onChange={(e) =>
                                setProfiles((old) =>
                                  e.target.checked ? [...old, p] : old.filter((v) => v !== p),
                                )
                              }
                            />
                            <span>{profileLabels[p]}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <label>
                      Cargos elegíveis (opcional)
                      <textarea
                        aria-label="Cargos elegíveis (opcional)"
                        value={jobs}
                        onChange={(e) => setJobs(e.target.value)}
                        placeholder={'Um cargo por linha. Ex.: Analista de TIC'}
                        maxLength={6050}
                      />
                    </label>
                    <p className="field-help">
                      Os critérios se acumulam: órgão, setor, cargo e perfil selecionados. Cargo não
                      concede permissão de acesso.
                    </p>
                  </details>
                </>
              )}
            </section>
            <details
              className="event-editor-options"
              id="event-form-location"
              tabIndex={-1}
              open
              onInvalidCapture={revealInvalidSection}
            >
              <summary>
                <span>
                  <MapPin size={20} aria-hidden="true" />
                  Formato e local
                </span>
                <ChevronDown size={19} aria-hidden="true" />
              </summary>
              <label>
                Formato do evento
                <select
                  aria-label="Formato do evento"
                  value={eventFormat}
                  onChange={(e) => {
                    setEventFormat(e.target.value as typeof eventFormat);
                    clearMarker();
                  }}
                >
                  {eventFormat === '' && <option value="">Formato não informado</option>}
                  <option value="presencial">Presencial</option>
                  <option value="online">Online</option>
                  <option value="hibrido">Híbrido</option>
                </select>
              </label>
              {eventFormat === 'online' && (
                <p className="field-help">Evento online, sem local físico.</p>
              )}
              <fieldset
                className="event-format-location"
                hidden={eventFormat === 'online'}
                disabled={eventFormat === 'online'}
              >
                <label>
                  Local cadastrado
                  <select
                    aria-label="Local cadastrado"
                    value={venueId}
                    onChange={(e) => {
                      setVenueId(e.target.value);
                      setRefreshVenueAddress(false);
                      clearMarker();
                    }}
                  >
                    <option value="">Outro local ou evento online</option>
                    {record?.venue_id && !venues.some((v) => v.id === record.venue_id) && (
                      <option value={record.venue_id}>{record.location} (local do evento)</option>
                    )}
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name === v.space ? v.name : `${v.name} — ${v.space}`}
                      </option>
                    ))}
                  </select>
                </label>
                {venueId && (
                  <p className="field-help">
                    {displayedAddress || 'Endereço não informado.'}
                    {chosenVenue?.capacity != null &&
                      ` · Capacidade do local: ${chosenVenue.capacity}`}
                  </p>
                )}
                {catalogAddressChanged && (
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={refreshVenueAddress}
                      onChange={(e) => setRefreshVenueAddress(e.target.checked)}
                    />
                    Atualizar endereço pelo cadastro de Locais
                  </label>
                )}
                <label hidden={Boolean(venueId)}>
                  Local ou modalidade
                  <input
                    name="location"
                    minLength={3}
                    maxLength={200}
                    required={!venueId && eventFormat !== 'online'}
                    disabled={Boolean(venueId)}
                    value={manualLocation}
                    onChange={(e) => {
                      setManualLocation(e.target.value);
                      clearMarker();
                    }}
                  />
                </label>
                {!venueId && (
                  <label>
                    Endereço completo
                    <input
                      name="venueAddress"
                      maxLength={1100}
                      placeholder="Rua, número, bairro, cidade, UF e CEP"
                      value={manualAddress}
                      onChange={(e) => {
                        setManualAddress(e.target.value);
                        clearMarker();
                      }}
                    />
                  </label>
                )}
              </fieldset>
              <label>
                Vagas
                <input
                  ref={capacityInput}
                  type="number"
                  name="capacity"
                  min={Math.max(1, record?.occupied || 0)}
                  max={10000}
                  value={capacity}
                  aria-describedby="event-capacity-help"
                  onChange={(e) => setCapacity(e.target.value)}
                />
              </label>
              <p id="event-capacity-help" className="field-help">
                Em branco, o evento fica sem limite total de vagas.
              </p>
              {exceedsVenue && (
                <p className="notice">O número de vagas supera a capacidade cadastrada do local.</p>
              )}
            </details>
            <details
              className="event-editor-options"
              id="event-form-schedule"
              tabIndex={-1}
              open
              onInvalidCapture={revealInvalidSection}
            >
              <summary>
                <span>
                  <CalendarDays size={20} aria-hidden="true" />
                  Data e horário
                </span>
                <ChevronDown size={19} aria-hidden="true" />
              </summary>
              <div className="event-day-fields">
                <label>
                  Data do evento
                  <DateInput
                    name="eventDate"
                    required
                    defaultValue={eventDateTime(record?.starts_at).slice(0, 10)}
                  />
                </label>
                <label>
                  Hora inicial
                  <input
                    name="eventTime"
                    type="time"
                    required
                    defaultValue={eventDateTime(record?.starts_at).slice(11, 16)}
                  />
                </label>
                <label>
                  Hora final
                  <input type="time" name="eventEndTime" defaultValue={mainEndFor(record)} />
                </label>
              </div>
              <p className="field-help">Horário de Recife. A hora final é opcional.</p>
              {additionalDays.map((day, index) => (
                <fieldset className="event-extra-day" key={index}>
                  <legend>Dia adicional {index + 1}</legend>
                  <div className="event-day-fields">
                    <label>
                      Data
                      <DateInput
                        aria-label={`Data do dia adicional ${index + 1}`}
                        required
                        value={day.date}
                        onValueChange={(next) => updateDay(index, 'date', next)}
                      />
                    </label>
                    <label>
                      Hora inicial
                      <input
                        type="time"
                        required
                        aria-label={`Hora inicial do dia adicional ${index + 1}`}
                        value={day.start}
                        onChange={(e) => updateDay(index, 'start', e.target.value)}
                      />
                    </label>
                    <label>
                      Hora final
                      <input
                        type="time"
                        aria-label={`Hora final do dia adicional ${index + 1}`}
                        value={day.end}
                        onChange={(e) => updateDay(index, 'end', e.target.value)}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`Remover dia adicional ${index + 1}`}
                    onClick={() => setAdditionalDays((old) => old.filter((_, i) => i !== index))}
                  >
                    Remover
                  </button>
                </fieldset>
              ))}
              {additionalDays.length < 30 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={(e) => {
                    const form = new FormData(e.currentTarget.form!);
                    const start = inputValue(form, 'eventTime');
                    const end = inputValue(form, 'eventEndTime');
                    setAdditionalDays((old) => [...old, { date: '', start, end }]);
                  }}
                >
                  Adicionar dia
                </button>
              )}
            </details>
            <details
              className="event-editor-options"
              id="event-form-registration"
              tabIndex={-1}
              onInvalidCapture={revealInvalidSection}
            >
              <summary>
                <span>
                  <Ticket size={20} aria-hidden="true" />
                  Período de inscrições
                </span>
                <ChevronDown size={19} aria-hidden="true" />
              </summary>
              <p className="field-help">
                Por padrão, abre agora e encerra no início do evento. Ao editar, as datas já
                definidas são mantidas.
              </p>
              <div className="two-columns">
                <label>
                  Abertura das inscrições
                  <DateInput
                    withTime
                    name="opensAt"
                    defaultValue={eventDateTime(record?.registration_opens_at).slice(0, 16)}
                  />
                </label>
                <label>
                  Encerramento das inscrições
                  <DateInput
                    withTime
                    name="closesAt"
                    defaultValue={eventDateTime(record?.registration_closes_at).slice(0, 16)}
                  />
                </label>
              </div>
              <p className="field-help">Horário de Recife.</p>
            </details>
            <details className="event-editor-options" id="event-form-credentialing" tabIndex={-1}>
              <summary>
                <span>
                  <ScanLine size={20} aria-hidden="true" />
                  Credenciamento
                </span>
                <ChevronDown size={19} aria-hidden="true" />
              </summary>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={ticketCheckInEnabled}
                  onChange={(e) => setTicketCheckInEnabled(e.target.checked)}
                />
                Credenciamento individual por ingresso
              </label>
              <p className="field-help">
                O ingresso de cada participante ganha um QR Code para a organização conferir a
                inscrição.
              </p>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={rotatingAttendanceEnabled}
                  onChange={(e) => setRotatingAttendanceEnabled(e.target.checked)}
                />
                Confirmação de presença por QR Code rotativo
              </label>
              <p className="field-help">
                A organização projeta o QR Code e o código numérico muda a cada 30 segundos.
              </p>
            </details>
            <details className="event-editor-options" id="event-form-identity" tabIndex={-1}>
              <summary>
                <span>
                  <ImageIcon size={20} aria-hidden="true" />
                  Identidade visual
                </span>
                <ChevronDown size={19} aria-hidden="true" />
              </summary>
              <p className="field-help">
                {audience === 'all'
                  ? 'Uma única capa para o cartão da Agenda e a página pública do evento.'
                  : 'A capa aparece no cartão da Agenda.'}
              </p>
              {cover && <img className="event-cover-preview" src={cover} alt="Prévia do cartão" />}
              <label>
                Capa do evento
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={preparingCover}
                  onChange={async (e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (!file) return;
                    setPreparingCover(true);
                    setError('');
                    try {
                      setCover(await prepareEventCover(file));
                      setShowcase((previous) => ({ ...previous, cover: null, useCardCover: true }));
                    } catch (error) {
                      setError((error as Error).message || 'Não foi possível abrir a imagem.');
                    } finally {
                      setPreparingCover(false);
                    }
                  }}
                />
              </label>
              {cover && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setCover(null);
                    setShowcase((previous) => ({ ...previous, cover: null, useCardCover: false }));
                  }}
                >
                  Remover imagem
                </button>
              )}
              {!id && audience === 'all' && (
                <>
                  <label>
                    Logomarca do organizador
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingShowcase}
                      onChange={async (e) => {
                        const file = e.currentTarget.files?.[0];
                        e.currentTarget.value = '';
                        if (!file) return;
                        setUploadingShowcase(true);
                        setError('');
                        try {
                          const logo = await prepareEventCover(file);
                          setShowcase((previous) => ({ ...previous, logo }));
                        } catch (error) {
                          setError(
                            (error as Error).message || 'Não foi possível abrir a logomarca.',
                          );
                        } finally {
                          setUploadingShowcase(false);
                        }
                      }}
                    />
                  </label>
                  {showcase.logo && (
                    <div>
                      <img
                        className="event-cover-preview"
                        src={showcase.logo}
                        alt="Prévia da logomarca"
                      />
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setShowcase((previous) => ({ ...previous, logo: null }))}
                      >
                        Remover logomarca
                      </button>
                    </div>
                  )}
                  <label>
                    Cor de destaque
                    <input
                      type="color"
                      value={showcase.accent}
                      onChange={(e) =>
                        setShowcase((previous) => ({ ...previous, accent: e.target.value }))
                      }
                    />
                  </label>
                  <ShowcaseBackgroundField
                    value={showcase.backgroundColor}
                    image={showcase.backgroundImage}
                    onColorChange={(color) =>
                      setShowcase((previous) => ({
                        ...previous,
                        backgroundColor: color,
                        backgroundImage: null,
                      }))
                    }
                    onImageChange={(image) =>
                      setShowcase((previous) => ({ ...previous, backgroundImage: image }))
                    }
                    setError={setError}
                    setUploading={setUploadingShowcase}
                  />
                </>
              )}
            </details>
            {!id && audience === 'all' && (
              <details
                className="event-editor-options"
                id="event-form-showcase"
                tabIndex={-1}
                onToggle={(event) => setShowcaseOpen(event.currentTarget.open)}
                onInvalidCapture={revealInvalidSection}
              >
                <summary>
                  <span>
                    <Globe size={20} aria-hidden="true" /> Página do evento
                  </span>
                  <ChevronDown size={19} aria-hidden="true" />
                </summary>
                <div className="showcase-fields">
                  <EventShowcaseFields
                    draft={showcase}
                    onChange={setShowcase}
                    location={publicLocation}
                    address={publicAddress}
                    online={eventFormat === 'online'}
                    cardCover={cover}
                    showIdentity={false}
                    mapVisible={showcaseOpen}
                    autoLocate={Boolean(venueId)}
                    setError={setError}
                    setUploading={setUploadingShowcase}
                  />
                  <label className="showcase-check">
                    <input
                      type="checkbox"
                      checked={publishShowcase}
                      onChange={(e) => setPublishShowcase(e.target.checked)}
                    />
                    Publicar a página junto com o evento
                  </label>
                </div>
              </details>
            )}
            {id && record?.status !== 'draft' && (
              <label>
                Situação do evento
                <select aria-label="Situação do evento" name="status" defaultValue={record?.status}>
                  <option value="open">Publicado</option>
                  <option value="closed">Encerrado</option>
                  <option value="cancelled">Cancelado</option>
                </select>
              </label>
            )}
            {id && record?.status === 'draft' && (
              <p className="notice">
                Não publicado: este evento ainda não aparece para os participantes.
              </p>
            )}
            {id && record?.status !== 'draft' && (
              <>
                <label>
                  Motivo da edição
                  <textarea name="reason" required minLength={3} maxLength={300} rows={3} />
                </label>
              </>
            )}
            {(!id || record?.status === 'draft') && (
              <div className="form-actions">
                <button
                  className="secondary"
                  type="submit"
                  disabled={busy || preparingCover || uploadingShowcase}
                >
                  {id ? 'Salvar alterações' : 'Criar evento'}
                </button>
                <button
                  className="primary"
                  type="button"
                  disabled={busy || preparingCover || uploadingShowcase}
                  onClick={(e) => {
                    const form = e.currentTarget.form;
                    if (!form) return;
                    const data = new FormData(form);
                    if (form.reportValidity()) void save(data, true);
                  }}
                >
                  Publicar evento
                </button>
              </div>
            )}
          </Form>
        )
      )}
      {confirmCapacity && (
        <Modal
          title="Vagas acima da capacidade do local"
          role="alertdialog"
          confirmOnDirty={false}
          dismissOnEscape
          onClose={correctCapacity}
        >
          <p>
            Você informou {capacity} vagas. O local cadastrado comporta {chosenVenue?.capacity}.
            Deseja continuar?
          </p>
          <div className="form-actions">
            <button className="secondary" type="button" autoFocus onClick={correctCapacity}>
              Corrigir vagas
            </button>
            <button
              className="primary"
              type="button"
              onClick={() => {
                const { form, publish } = confirmCapacity;
                setConfirmCapacity(null);
                void save(form, publish, true);
              }}
            >
              Continuar assim
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
