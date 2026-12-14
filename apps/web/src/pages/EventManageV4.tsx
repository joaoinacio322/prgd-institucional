import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, catalogItems } from '../api';
import grgdLogo from '../assets/grgd-logo.png';
import ContactsRepeater, {
  cleanContactsForSave,
  emptyContact,
  normalizeContacts,
  type ContactEntry,
} from '../components/ContactsRepeater';
import { prepareEventCover } from '../components/event-cover';
import type { ShowcaseDraft, ShowcaseState } from '../components/EventShowcaseView';
import { prepareOrgLogo } from '../components/InstitutionFields';
import { ErrorNotice } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import StructuredAddressFields, {
  composeStructuredAddressLine,
  emptyStructuredAddress,
  parseStructuredAddressLine,
  type StructuredAddress,
} from '../components/StructuredAddressFields';
import type { AccessProfile, Context, Event, Organization } from '../types';

type EventEditRecord = Event & {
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
  address_complement?: string | null;
  address_reference: string | null;
  postal_code: string | null;
  neighborhood: string | null;
  municipality: string | null;
  state: string | null;
  capacity: number | null;
};

type DayRow = {
  id: string;
  date: string;
  start: string;
  end: string;
};

type ProgramActivity = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  speakers: string;
  room: string;
  visible: boolean;
};

type CredentialingOperator = {
  id: string;
  station: string;
  operator_name: string;
  email: string;
  display_code: string;
  notify_email: boolean;
  email_status: string;
  created_at: string;
};

type VisibilityMode = 'public_open' | 'private_open' | 'closed' | 'draft';
type FormatValue = 'presencial' | 'online' | 'hibrido';
type BgMode = 'image' | 'soft';

const FORMAT_LABELS: Record<FormatValue, string> = {
  presencial: 'Presencial',
  online: 'Online',
  hibrido: 'Híbrido',
};

const ACCENT_PRESETS = [
  { id: 'primary', label: 'Azul institucional', hex: '#0047C1' },
  { id: 'cyan', label: 'Ciano', hex: '#0891B2' },
  { id: 'navy', label: 'Marinho', hex: '#071A3F' },
];

function recifeDateTime(iso?: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('sv-SE', { timeZone: 'America/Recife' }).replace(' ', 'T');
}

function toRecifeInstant(date: string, time: string) {
  return new Date(`${date}T${time}:00-03:00`).toISOString();
}

function extractDays(ev: EventEditRecord): DayRow[] {
  if (ev.day_schedule && ev.day_schedule.length > 0) {
    return ev.day_schedule.map((slot, idx) => {
      const startDt = recifeDateTime(slot.startsAt);
      const endDt = recifeDateTime(slot.endsAt);
      return {
        id: `day-${idx + 1}`,
        date: startDt.slice(0, 10),
        start: startDt.slice(11, 16) || '08:30',
        end: endDt ? endDt.slice(11, 16) : '',
      };
    });
  }
  const firstStart = recifeDateTime(ev.starts_at);
  const firstEnd = recifeDateTime(ev.ends_at);
  const firstDate = firstStart.slice(0, 10);
  const firstTime = firstStart.slice(11, 16) || '08:30';
  const sameDayEnd = firstEnd && firstEnd.slice(0, 10) === firstDate ? firstEnd.slice(11, 16) : '';
  const rows: DayRow[] = [{ id: 'day-1', date: firstDate, start: firstTime, end: sameDayEnd }];
  for (const [idx, extraDate] of (ev.additional_days ?? []).entries()) {
    rows.push({ id: `day-${idx + 2}`, date: extraDate, start: firstTime, end: '' });
  }
  return rows;
}

function formatDaysSummary(days: DayRow[]) {
  if (!days.length) return 'Data não informada';
  const fmt = (iso: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  };
  if (days.length === 1) {
    const d = days[0];
    return `${fmt(d.date)} · ${d.start}${d.end ? ` às ${d.end}` : ''}`;
  }
  const first = days[0];
  const last = days[days.length - 1];
  return `${days.length} dias (${fmt(first.date)} a ${fmt(last.date)}) · ${first.start}${first.end ? ` às ${first.end}` : ''}`;
}

function venueDisplayName(v: VenueOption) {
  return v.name === v.space || !v.space ? v.name : `${v.name} — ${v.space}`;
}

function venueFullAddress(v: VenueOption) {
  return (
    [
      [v.address, v.address_number, v.address_complement].filter(Boolean).join(', '),
      v.neighborhood,
      [v.municipality, v.state].filter(Boolean).join(' - '),
      v.postal_code?.replace(/^(\d{5})(\d{3})$/, '$1-$2'),
      v.address_reference,
    ]
      .filter(Boolean)
      .join(' · ') || ''
  );
}

function previewPasswordPattern(fullName: string) {
  const parts = fullName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let initials = 'XX';
  if (parts.length >= 2) {
    initials = (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  } else if (parts.length === 1 && parts[0].length >= 2) {
    initials = parts[0].slice(0, 2).toUpperCase();
  } else if (parts.length === 1) {
    initials = (parts[0][0] + 'X').toUpperCase();
  }
  return `PRGD_${initials}###@ati`;
}

function deriveVisibilityMode(ev: EventEditRecord): VisibilityMode {
  if (ev.status === 'draft') return 'draft';
  if (ev.status === 'closed' || ev.status === 'cancelled') return 'closed';
  const now = Date.now();
  if (new Date(ev.registration_closes_at).getTime() <= now) return 'closed';
  return ev.audience === 'restricted' ? 'private_open' : 'public_open';
}

function nextIsoDay(iso: string) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : new Date().toLocaleDateString('sv-SE');
  const d = new Date(`${base}T12:00:00-03:00`);
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
}

export default function EventManageV4({
  id,
  ctx,
  focusSection,
  initialMessage,
  onBack,
  onOpenInscritos,
  onOpenRelatorios,
}: {
  id: string;
  ctx: Context;
  focusSection?: string;
  initialMessage?: string;
  onBack: () => void;
  onOpenInscritos: () => void;
  onOpenRelatorios: () => void;
}) {
  // Loaded server state
  const [event, setEvent] = useState<EventEditRecord | null>(null);
  const [showcase, setShowcase] = useState<ShowcaseState | null>(null);
  const [programRev, setProgramRev] = useState(0);
  const [activities, setActivities] = useState<ProgramActivity[]>([]);
  const [operators, setOperators] = useState<CredentialingOperator[]>([]);
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [presentCount, setPresentCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  // Editable fields — Informações do evento
  const [title, setTitle] = useState('');
  const [eventFormat, setEventFormat] = useState<FormatValue>('presencial');
  const [visibilityMode, setVisibilityMode] = useState<VisibilityMode>('public_open');
  const [days, setDays] = useState<DayRow[]>([]);
  const [editingDates, setEditingDates] = useState(false);
  const [capacity, setCapacity] = useState('');
  const [selectedVenueId, setSelectedVenueId] = useState('');
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [customAddress, setCustomAddress] = useState<StructuredAddress>(() =>
    emptyStructuredAddress(),
  );
  const [streamUrl, setStreamUrl] = useState('');
  const [about, setAbout] = useState('');
  const [orgIds, setOrgIds] = useState<string[]>([]);

  // Editable fields — Organizador, contato e aparência
  const [organizer, setOrganizer] = useState('');
  const [organizerLogo, setOrganizerLogo] = useState<string | null>(null);
  const [contacts, setContacts] = useState<ContactEntry[]>(() => [emptyContact()]);
  const [coverImage, setCoverImage] = useState<string | null>(null);
  const [accent, setAccent] = useState('#0047C1');
  const [bgMode, setBgMode] = useState<BgMode>('image');

  // Editable fields — Credenciamento
  const [ticketCheckInEnabled, setTicketCheckInEnabled] = useState(false);
  const [rotatingAttendanceEnabled, setRotatingAttendanceEnabled] = useState(true);
  const [presenceButtonEnabled, setPresenceButtonEnabled] = useState(true);

  // Dirty-state snapshots
  const [initialCoreSnap, setInitialCoreSnap] = useState('');
  const [initialProgramSnap, setInitialProgramSnap] = useState('');
  const [initialShowcaseSnap, setInitialShowcaseSnap] = useState('');

  // Modals & UI feedback
  const [busy, setBusy] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(initialMessage || '');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);

  // Activity modal state
  const [activityModal, setActivityModal] = useState<{
    mode: 'create' | 'edit';
    id: string;
    dayDate: string;
    start: string;
    end: string;
    title: string;
    speakers: string;
    room: string;
    visible: boolean;
  } | null>(null);

  // New credentialing operator modal state
  const [operatorModalOpen, setOperatorModalOpen] = useState(false);
  const [opStation, setOpStation] = useState('');
  const [opName, setOpName] = useState('');
  const [opEmail, setOpEmail] = useState('');
  const [opNotify, setOpNotify] = useState(true);
  const [opBusy, setOpBusy] = useState(false);
  const [opError, setOpError] = useState('');

  // Inline QR validator modal state (real check-in verification)
  const [validatorOpen, setValidatorOpen] = useState(false);
  const [ticketCodeInput, setTicketCodeInput] = useState('');
  const [validatorBusy, setValidatorBusy] = useState(false);
  const [validatorError, setValidatorError] = useState('');
  const [validatorResult, setValidatorResult] = useState<{
    participant: string;
    eventTitle: string;
  } | null>(null);

  // Autocheckin projection / presence button state
  const [projectingBusy, setProjectingBusy] = useState(false);
  const [presenceSwitchBusy, setPresenceSwitchBusy] = useState(false);

  const toastTimer = useRef<number | undefined>(undefined);
  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3400);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api<EventEditRecord>(`/api/eventos/${id}/edicao`),
      api<ShowcaseState>(`/api/eventos/${id}/divulgacao`).catch(() => null),
      api<{ revision: number; activities: ProgramActivity[] }>(`/api/eventos/${id}/programacao`).catch(
        () => ({ revision: 0, activities: [] }),
      ),
      api<{ items: CredentialingOperator[] }>(`/api/eventos/${id}/credenciamento/operadores`).catch(
        () => ({ items: [] }),
      ),
      catalogItems<VenueOption>('/api/locais').catch(() => [] as VenueOption[]),
      catalogItems<Organization>('/api/orgaos').catch(() => [] as Organization[]),
    ])
      .then(([ev, sc, prog, ops, vList, oList]) => {
        if (!active) return;
        setEvent(ev);
        setShowcase(sc);
        setProgramRev(prog.revision);
        setActivities(prog.activities);
        setOperators(ops.items);
        setVenues(vList);
        setOrganizations(oList);

        const parsedDays = extractDays(ev);
        const fmt = (ev.event_format ?? 'presencial') as FormatValue;
        const vis = deriveVisibilityMode(ev);
        const cap = ev.capacity == null ? '' : String(ev.capacity);
        const vId = ev.venue_id ?? '';
        const vName = ev.location ?? '';
        const vAddr = ev.venue_address ?? '';
        const sUrl = ev.stream_url ?? sc?.draft.streamUrl ?? '';
        const desc = ev.description ?? '';
        const orgList = ev.organization_ids ?? [];
        const checkIn = Boolean(ev.ticket_check_in_enabled);
        const rotating = ev.rotating_attendance_enabled !== false;
        const presBtn = ev.presence_button_enabled !== false;
        const cover = ev.cover_image ?? sc?.draft.cover ?? null;

        const orgText = sc?.draft.organizer || 'GRGD · Governo Digital de Pernambuco (ATI-PE)';
        const orgLogo = sc?.draft.logo ?? null;
        const cEmail = sc?.draft.contact ?? '';
        const cWhats = sc?.draft.contactWhatsapp ?? '';
        const loadedContacts = normalizeContacts(sc?.draft.contacts, [
          { name: '', phone: cWhats, email: cEmail },
        ]);
        const loadedCustomAddr = vId
          ? emptyStructuredAddress()
          : parseStructuredAddressLine(vAddr);
        const acc = sc?.draft.accent || '#0047C1';
        const bg: BgMode = sc?.draft.backgroundColor ? 'soft' : 'image';

        setTitle(ev.title);
        setEventFormat(fmt);
        setVisibilityMode(vis);
        setDays(parsedDays);
        setCapacity(cap);
        setSelectedVenueId(vId);
        setVenueName(vName);
        setVenueAddress(vAddr);
        setCustomAddress(loadedCustomAddr);
        setStreamUrl(sUrl);
        setAbout(desc);
        setOrgIds(orgList);
        setTicketCheckInEnabled(checkIn);
        setRotatingAttendanceEnabled(rotating);
        setPresenceButtonEnabled(presBtn);
        setCoverImage(cover);

        setOrganizer(orgText);
        setOrganizerLogo(orgLogo);
        setContacts(loadedContacts);
        setAccent(acc);
        setBgMode(bg);

        setInitialCoreSnap(
          JSON.stringify({
            title: ev.title,
            eventFormat: fmt,
            visibilityMode: vis,
            days: parsedDays,
            capacity: cap,
            selectedVenueId: vId,
            venueName: vName,
            venueAddress: vAddr,
            customAddress: loadedCustomAddr,
            streamUrl: sUrl,
            about: desc,
            orgIds: orgList,
            ticketCheckInEnabled: checkIn,
            rotatingAttendanceEnabled: rotating,
            coverImage: cover,
          }),
        );
        setInitialProgramSnap(JSON.stringify(prog.activities));
        setInitialShowcaseSnap(
          JSON.stringify({
            organizer: orgText,
            organizerLogo: orgLogo,
            contacts: loadedContacts,
            accent: acc,
            bgMode: bg,
            coverImage: cover,
            about: desc,
            streamUrl: sUrl,
          }),
        );

        if (ev.status !== 'draft') {
          api<{ present: number }>(`/api/eventos/${id}/presenca`)
            .then((stats) => active && setPresentCount(stats.present))
            .catch(() => {});
        } else {
          setPresentCount(null);
        }
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, reloadTick]);

  useEffect(() => {
    if (loading || !focusSection) return;
    const anchor =
      focusSection === 'credenciamento'
        ? 'credenciamento'
        : focusSection === 'programacao'
          ? 'programacao-card'
          : focusSection === 'pagina'
            ? 'aparencia-card'
            : null;
    if (!anchor) return;
    requestAnimationFrame(() => {
      document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [loading, focusSection]);

  const currentCoreSnap = useMemo(
    () =>
      JSON.stringify({
        title,
        eventFormat,
        visibilityMode,
        days,
        capacity,
        selectedVenueId,
        venueName,
        venueAddress,
        customAddress,
        streamUrl,
        about,
        orgIds,
        ticketCheckInEnabled,
        rotatingAttendanceEnabled,
        coverImage,
      }),
    [
      title,
      eventFormat,
      visibilityMode,
      days,
      capacity,
      selectedVenueId,
      venueName,
      venueAddress,
      customAddress,
      streamUrl,
      about,
      orgIds,
      ticketCheckInEnabled,
      rotatingAttendanceEnabled,
      coverImage,
    ],
  );

  const currentProgramSnap = useMemo(() => JSON.stringify(activities), [activities]);

  const currentShowcaseSnap = useMemo(
    () =>
      JSON.stringify({
        organizer,
        organizerLogo,
        contacts,
        accent,
        bgMode,
        coverImage,
        about,
        streamUrl,
      }),
    [organizer, organizerLogo, contacts, accent, bgMode, coverImage, about, streamUrl],
  );

  const coreDirty = Boolean(initialCoreSnap && currentCoreSnap !== initialCoreSnap);
  const programDirty = Boolean(initialProgramSnap && currentProgramSnap !== initialProgramSnap);
  const showcaseDirty = Boolean(initialShowcaseSnap && currentShowcaseSnap !== initialShowcaseSnap);
  const isEventDirty = coreDirty || programDirty || showcaseDirty;

  const selectedVenue = useMemo(
    () => (eventFormat === 'online' ? undefined : venues.find((v) => v.id === selectedVenueId)),
    [eventFormat, venues, selectedVenueId],
  );

  const venueMatchesCatalog = Boolean(
    selectedVenue &&
      venueName.trim() === venueDisplayName(selectedVenue).trim() &&
      venueAddress.trim() === venueFullAddress(selectedVenue).trim(),
  );

  const publicUrl = showcase?.slug ? `${window.location.origin}/eventos/${showcase.slug}` : null;
  const validatorUrl = `${window.location.origin}/#eventos/${id}/credenciamento`;
  const projectionUrl = `${window.location.origin}/?projetarPresenca=${id}`;

  const statusBadge = useMemo(() => {
    if (!event) return 'Carregando';
    if (event.status === 'draft') return 'Não publicado';
    if (event.lifecycle === 'cancelled' || event.status === 'cancelled') return 'Cancelado';
    if (event.status === 'closed' || event.lifecycle === 'finished') return 'Encerrado';
    if (new Date(event.registration_closes_at).getTime() <= Date.now()) return 'Inscrições encerradas';
    return 'Inscrições abertas';
  }, [event]);

  function handleExit() {
    if (busy) return;
    if (isEventDirty) {
      setDiscardOpen(true);
      return;
    }
    onBack();
  }

  function copyText(text: string, message: string) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
    showToast(message);
  }

  function handleVenueChange(nextId: string) {
    setSelectedVenueId(nextId);
    if (!nextId) {
      setVenueAddress('');
      return;
    }
    const found = venues.find((v) => v.id === nextId);
    if (found) {
      setVenueName(venueDisplayName(found));
      setVenueAddress(venueFullAddress(found));
    }
  }

  async function handleCoverUpload(file: File | undefined) {
    if (!file) return;
    setUploadingMedia(true);
    setError('');
    try {
      const prepared = await prepareEventCover(file);
      setCoverImage(prepared);
      showToast('Nova capa carregada — clique em Salvar alterações para aplicar');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleLogoUpload(file: File | undefined) {
    if (!file) return;
    if (
      !['image/png', 'image/svg+xml', 'image/webp'].includes(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      setError('Escolha uma logo PNG, SVG ou WEBP de até 2 MB.');
      return;
    }
    setUploadingMedia(true);
    setError('');
    try {
      const prepared = await prepareOrgLogo(file);
      setOrganizerLogo(prepared);
      showToast('Logo personalizada carregada — clique em Salvar alterações');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploadingMedia(false);
    }
  }

  function openNewActivity() {
    const first = days[0];
    setActivityModal({
      mode: 'create',
      id: crypto.randomUUID(),
      dayDate: first?.date || new Date().toLocaleDateString('sv-SE'),
      start: first?.start || '09:00',
      end: first?.end && first.end > (first.start || '09:00') ? first.end : '10:30',
      title: '',
      speakers: '',
      room: '',
      visible: true,
    });
  }

  function openEditActivity(act: ProgramActivity) {
    const s = recifeDateTime(act.startsAt);
    const e = recifeDateTime(act.endsAt);
    setActivityModal({
      mode: 'edit',
      id: act.id,
      dayDate: s.slice(0, 10),
      start: s.slice(11, 16),
      end: e.slice(11, 16),
      title: act.title,
      speakers: act.speakers,
      room: act.room,
      visible: act.visible,
    });
  }

  function commitActivityModal(e: FormEvent) {
    e.preventDefault();
    if (!activityModal) return;
    const cleanTitle = activityModal.title.trim();
    if (!cleanTitle) return;
    if (!activityModal.start || !activityModal.end || activityModal.end <= activityModal.start) {
      setError('O horário final da atividade precisa ser posterior ao horário inicial.');
      return;
    }
    const nextItem: ProgramActivity = {
      id: activityModal.id,
      title: cleanTitle,
      startsAt: toRecifeInstant(activityModal.dayDate, activityModal.start),
      endsAt: toRecifeInstant(activityModal.dayDate, activityModal.end),
      speakers: activityModal.speakers.trim(),
      room: activityModal.room.trim(),
      visible: activityModal.visible,
    };
    setActivities((prev) => {
      const updated =
        activityModal.mode === 'create'
          ? [...prev, nextItem]
          : prev.map((item) => (item.id === nextItem.id ? nextItem : item));
      return [...updated].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    });
    setActivityModal(null);
    setError('');
    showToast(
      activityModal.mode === 'create'
        ? 'Atividade adicionada — clique em Salvar alterações'
        : 'Atividade atualizada — clique em Salvar alterações',
    );
  }

  async function saveAllChanges() {
    if (!event || !isEventDirty || busy || uploadingMedia) return;
    setError('');

    const cleanTitle = title.trim();
    const cleanAbout = about.trim();
    if (cleanTitle.length < 3 || cleanAbout.length < 3) {
      setError('Informe título e apresentação do evento (mínimo 3 caracteres).');
      return;
    }

    const nextAudience: 'all' | 'restricted' =
      visibilityMode === 'private_open'
        ? 'restricted'
        : visibilityMode === 'public_open'
          ? 'all'
          : (event.audience as 'all' | 'restricted');

    if (nextAudience === 'restricted' && orgIds.length === 0) {
      setError('Eventos privados exigem ao menos um órgão selecionado.');
      return;
    }

    const sortedDays = [...days].sort((a, b) => a.date.localeCompare(b.date));
    if (
      sortedDays.length === 0 ||
      sortedDays.some((d) => !d.date || !d.start) ||
      new Set(sortedDays.map((d) => d.date)).size !== sortedDays.length
    ) {
      setError('Confira as datas e horários dos dias do evento.');
      return;
    }
    if (sortedDays.some((d) => d.end && d.end <= d.start)) {
      setError('O horário de término precisa ser posterior ao início em cada dia.');
      return;
    }

    const firstDay = sortedDays[0];
    const computedStartsAt = toRecifeInstant(firstDay.date, firstDay.start);
    const sameStart = recifeDateTime(event.starts_at).slice(0, 16) === `${firstDay.date}T${firstDay.start}`;
    const startsAt = sameStart ? event.starts_at : computedStartsAt;
    const daySchedule = sortedDays.map((d, idx) => ({
      startsAt: idx === 0 ? startsAt : toRecifeInstant(d.date, d.start),
      endsAt: d.end ? toRecifeInstant(d.date, d.end) : null,
    }));

    const nextStatus =
      event.status === 'draft'
        ? visibilityMode === 'draft'
          ? 'draft'
          : 'open'
        : visibilityMode === 'closed'
          ? 'closed'
          : 'open';

    const nowMs = Date.now();
    let registrationOpensAt = event.registration_opens_at;
    let registrationClosesAt = event.registration_closes_at;
    if (visibilityMode === 'public_open' || visibilityMode === 'private_open') {
      if (Date.parse(registrationClosesAt) <= nowMs || Date.parse(registrationClosesAt) > Date.parse(startsAt)) {
        registrationOpensAt = new Date(Math.min(Date.parse(registrationOpensAt), nowMs - 60_000)).toISOString();
        registrationClosesAt = startsAt;
      }
    } else if (visibilityMode === 'closed') {
      if (Date.parse(registrationClosesAt) > nowMs && Date.parse(startsAt) > nowMs) {
        registrationOpensAt = new Date(nowMs - 120_000).toISOString();
        registrationClosesAt = new Date(nowMs - 60_000).toISOString();
      }
    }

    const cleanedContacts = cleanContactsForSave(contacts);
    for (const c of cleanedContacts) {
      if (c.phone && (c.phone.length < 10 || c.phone.length > 11)) {
        setError('Confira os telefones nos contatos: informe DDD + 8 ou 9 dígitos.');
        return;
      }
      if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) {
        setError(`E-mail inválido nos contatos: ${c.email}`);
        return;
      }
    }
    const primaryEmail = cleanedContacts.find((c) => c.email)?.email ?? '';
    const primaryPhone = cleanedContacts.find((c) => c.phone)?.phone ?? '';
    const effectiveVenueAddress = selectedVenue
      ? venueAddress.trim() || venueFullAddress(selectedVenue)
      : composeStructuredAddressLine(customAddress) || venueAddress.trim();

    setBusy(true);
    try {
      let latestEventVersion = event.version;
      const shouldPublishDraft = event.status === 'draft' && nextStatus === 'open';

      if (coreDirty) {
        const corePayload = {
          title: cleanTitle,
          description: cleanAbout,
          startsAt,
          daySchedule,
          coverImage,
          venueId: eventFormat === 'online' ? null : venueMatchesCatalog ? selectedVenue!.id : null,
          eventFormat,
          ticketCheckInEnabled,
          rotatingAttendanceEnabled,
          registrationOpensAt,
          registrationClosesAt,
          location: eventFormat === 'online' ? 'Evento online' : venueName.trim(),
          venueAddress: eventFormat === 'online' ? null : effectiveVenueAddress || null,
          streamUrl: eventFormat === 'presencial' ? null : streamUrl.trim() || null,
          capacity: capacity.trim() === '' ? null : Number(capacity.trim()),
          audience: nextAudience,
          organizationIds: nextAudience === 'restricted' ? orgIds : [],
          organizationQuotaEnabled: nextAudience === 'restricted' ? Boolean(event.organization_quota_enabled) : false,
          organizationQuotas:
            nextAudience === 'restricted' && event.organization_quota_enabled
              ? (event.organization_quotas ?? []).map((q) => ({
                  organizationId: q.organizationId,
                  capacity: q.capacity,
                }))
              : [],
          sectorIds: nextAudience === 'restricted' ? event.sector_ids : [],
          eligibleProfiles: nextAudience === 'restricted' ? event.eligible_profiles : [],
          jobTitles: nextAudience === 'restricted' ? event.job_titles : [],
          responsibleId: event.responsible_id || ctx.personId,
        };

        if (shouldPublishDraft) {
          await api(`/api/eventos/${id}/publicar`, {
            expectedVersion: event.version,
            data: corePayload,
          });
        } else {
          await api(`/api/eventos/${id}/editar`, {
            expectedVersion: event.version,
            reason: 'Atualização de informações no gerenciamento do evento',
            data: { ...corePayload, status: nextStatus },
          });
        }
        latestEventVersion += 1;
      }

      if (programDirty) {
        await api(`/api/eventos/${id}/programacao`, {
          expectedRevision: programRev,
          activities,
        });
      }

      if ((showcaseDirty || shouldPublishDraft) && showcase) {
        const nextDraft: ShowcaseDraft = {
          description: cleanAbout,
          organizer: organizer.trim(),
          contact: primaryEmail,
          ...(primaryPhone ? { contactWhatsapp: formatPhone(primaryPhone) } : {}),
          ...(cleanedContacts.length > 0 ? { contacts: cleanedContacts } : {}),
          ...(eventFormat !== 'presencial' && streamUrl.trim() ? { streamUrl: streamUrl.trim() } : {}),
          accent,
          backgroundColor: bgMode === 'soft' ? accent : '',
          backgroundImage: null,
          cover: null,
          logo: organizerLogo,
          useCardCover: Boolean(coverImage),
          map: showcase.draft.map ?? null,
        };
        const canRepublish =
          nextAudience === 'all' &&
          nextStatus === 'open' &&
          !event.organization_quota_enabled &&
          (showcase.published || shouldPublishDraft);
        await api(`/api/eventos/${id}/divulgacao`, {
          action: canRepublish ? 'publish' : 'save',
          expectedRevision: showcase.revision,
          expectedEventVersion: latestEventVersion,
          draft: nextDraft,
        });
      }

      setEditingDates(false);
      setReloadTick((v) => v + 1);
      showToast('Alterações do evento salvas com sucesso!');
    } catch (e) {
      setError((e as Error).message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }

  async function publishPublicPageNow() {
    if (!event || !showcase || publishBusy) return;
    setPublishBusy(true);
    setError('');
    try {
      let currentVersion = event.version;
      if (event.status === 'draft') {
        const sortedDays = extractDays(event);
        await api(`/api/eventos/${id}/publicar`, {
          expectedVersion: event.version,
          data: {
            title: event.title,
            description: event.description,
            startsAt: event.starts_at,
            daySchedule: sortedDays.map((d, idx) => ({
              startsAt: idx === 0 ? event.starts_at : toRecifeInstant(d.date, d.start),
              endsAt: d.end ? toRecifeInstant(d.date, d.end) : null,
            })),
            coverImage: event.cover_image ?? null,
            venueId: event.venue_id ?? null,
            eventFormat: event.event_format ?? 'presencial',
            ticketCheckInEnabled: Boolean(event.ticket_check_in_enabled),
            rotatingAttendanceEnabled: event.rotating_attendance_enabled !== false,
            registrationOpensAt: event.registration_opens_at,
            registrationClosesAt: event.registration_closes_at,
            location: event.location,
            venueAddress: event.venue_address ?? null,
            streamUrl: event.stream_url ?? null,
            capacity: event.capacity ?? null,
            audience: event.audience as 'all' | 'restricted',
            organizationIds: event.organization_ids ?? [],
            organizationQuotaEnabled: Boolean(event.organization_quota_enabled),
            organizationQuotas: (event.organization_quotas ?? []).map((q) => ({
              organizationId: q.organizationId,
              capacity: q.capacity,
            })),
            sectorIds: event.sector_ids ?? [],
            eligibleProfiles: event.eligible_profiles ?? [],
            jobTitles: event.job_titles ?? [],
            responsibleId: event.responsible_id || ctx.personId,
          },
        });
        currentVersion += 1;
      }

      if (event.audience === 'all' && !event.organization_quota_enabled) {
        const cleanedForPub = cleanContactsForSave(contacts);
        const pubEmail = cleanedForPub.find((c) => c.email)?.email ?? '';
        const pubPhone = cleanedForPub.find((c) => c.phone)?.phone ?? '';
        await api(`/api/eventos/${id}/divulgacao`, {
          action: 'publish',
          expectedRevision: showcase.revision,
          expectedEventVersion: currentVersion,
          draft: {
            description: about.trim() || event.description,
            organizer: organizer.trim(),
            contact: pubEmail,
            ...(pubPhone ? { contactWhatsapp: formatPhone(pubPhone) } : {}),
            ...(cleanedForPub.length > 0 ? { contacts: cleanedForPub } : {}),
            ...(eventFormat !== 'presencial' && streamUrl.trim()
              ? { streamUrl: streamUrl.trim() }
              : {}),
            accent,
            backgroundColor: bgMode === 'soft' ? accent : '',
            backgroundImage: null,
            cover: null,
            logo: organizerLogo,
            useCardCover: Boolean(coverImage),
            map: showcase.draft.map ?? null,
          },
        });
      }
      setReloadTick((v) => v + 1);
      showToast('Página pública do evento publicada!');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPublishBusy(false);
    }
  }

  async function handleCreateOperator(e: FormEvent) {
    e.preventDefault();
    if (opBusy) return;
    setOpBusy(true);
    setOpError('');
    try {
      const created = await api<CredentialingOperator>(
        `/api/eventos/${id}/credenciamento/operadores`,
        {
          station: opStation.trim(),
          operatorName: opName.trim(),
          email: opEmail.trim(),
          notifyEmail: opNotify,
        },
      );
      setOperators((prev) => [created, ...prev]);
      setOpStation('');
      setOpName('');
      setOpEmail('');
      setOpNotify(true);
      setOperatorModalOpen(false);
      showToast(
        created.email_status === 'sent'
          ? `Perfil criado! Senha ${created.display_code} enviada para ${created.email}.`
          : `Perfil criado! Senha do evento: ${created.display_code} (SMTP local não configurado).`,
      );
    } catch (err) {
      setOpError((err as Error).message);
    } finally {
      setOpBusy(false);
    }
  }

  async function revokeOperator(opId: string) {
    try {
      await api(`/api/eventos/${id}/credenciamento/operadores/${opId}/revogar`, {});
      setOperators((prev) => prev.filter((o) => o.id !== opId));
      showToast('Perfil de credenciamento revogado.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function verifyTicketCode(e: FormEvent) {
    e.preventDefault();
    if (!ticketCodeInput.trim() || validatorBusy) return;
    setValidatorBusy(true);
    setValidatorError('');
    setValidatorResult(null);
    try {
      const res = await api<{ participant: string; eventTitle: string }>(
        `/api/eventos/${id}/credenciamento/verificar`,
        { code: ticketCodeInput.trim() },
      );
      setValidatorResult(res);
      setTicketCodeInput('');
    } catch (err) {
      setValidatorError((err as Error).message);
    } finally {
      setValidatorBusy(false);
    }
  }

  async function togglePresenceButton() {
    if (presenceSwitchBusy) return;
    setPresenceSwitchBusy(true);
    try {
      const res = await api<{ enabled: boolean }>(`/api/eventos/${id}/presenca/botao`, {
        enabled: !presenceButtonEnabled,
      });
      setPresenceButtonEnabled(res.enabled);
      showToast(
        res.enabled
          ? 'Botão de confirmar presença habilitado.'
          : 'Botão de confirmar presença desabilitado.',
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPresenceSwitchBusy(false);
    }
  }

  async function startProjection() {
    if (projectingBusy) return;
    setProjectingBusy(true);
    setError('');
    try {
      await api(`/api/eventos/${id}/presenca/iniciar-projecao`, {});
      window.location.assign(`/?projetarPresenca=${id}#eventos/${id}/credenciamento`);
    } catch (err) {
      setError((err as Error).message);
      setProjectingBusy(false);
    }
  }

  function dayNumberForActivity(iso: string) {
    const actDate = recifeDateTime(iso).slice(0, 10);
    const idx = days.findIndex((d) => d.date === actDate);
    return idx >= 0 ? idx + 1 : 1;
  }

  if (loading && !event) {
    return (
      <div className="v4-evcreate-hub">
        <div className="v4-empty-card" role="status">
          <span className="material-symbols-outlined" aria-hidden="true">
            hourglass_top
          </span>
          <p className="v4-event-meta">Carregando gerenciamento do evento…</p>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="v4-evcreate-hub">
        <ErrorNotice message={error || 'Evento não encontrado.'} />
        <div>
          <button type="button" className="v4-btn-secondary" onClick={onBack}>
            Voltar para Agenda de eventos
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="v4-evcreate-hub">
      {/* Contextual Back & Header */}
      <section className="v4-evcreate-head-wrap">
        <button type="button" className="v4-back-link" onClick={handleExit}>
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Agenda de eventos</span>
        </button>

        <header className="v4-editorial-header">
          <div className="v4-editorial-left">
            <div className="v4-editorial-badges">
              <span className="v4-pill-tonal">{statusBadge}</span>
              <span className="v4-event-meta" style={{ fontWeight: 600 }}>
                {FORMAT_LABELS[eventFormat]} · {event.audience === 'all' ? 'Público' : 'Privado'}
              </span>
            </div>
            <h1 className="v4-editorial-title">{event.title}</h1>
          </div>

          <div className="v4-editorial-actions">
            <button type="button" className="v4-btn-secondary" onClick={onOpenInscritos}>
              <span
                className="material-symbols-outlined"
                aria-hidden="true"
                style={{ color: 'var(--v4-primary)' }}
              >
                badge
              </span>
              <span>Inscritos ({event.occupied ?? 0})</span>
            </button>

            <button type="button" className="v4-btn-secondary" onClick={handleExit}>
              Cancelar
            </button>

            <button
              type="button"
              className="v4-btn-primary"
              disabled={!isEventDirty || busy || uploadingMedia}
              onClick={() => void saveAllChanges()}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                save
              </span>
              <span>{busy ? 'Salvando…' : 'Salvar alterações'}</span>
            </button>
          </div>
        </header>
      </section>

      <ErrorNotice message={error} />

      {/* Auto-generated Public Page Link Banner */}
      <section className="v4-evmanage-link-banner" aria-label="Link da página pública gerada">
        <div className="v4-evmanage-link-left">
          <span className="v4-evcreate-icon-box" style={{ width: '42px', height: '42px' }} aria-hidden="true">
            <span className="material-symbols-outlined">link</span>
          </span>
          <div className="v4-evmanage-link-copy">
            <span className="v4-event-meta" style={{ fontWeight: 600 }}>
              Link da página pública (gerado automaticamente)
            </span>
            {showcase?.published && publicUrl ? (
              <span className="v4-mono-meta v4-evmanage-url-wrap" style={{ color: 'var(--v4-primary)' }}>
                {publicUrl}
              </span>
            ) : event.audience === 'restricted' ? (
              <span className="v4-event-meta">
                Evento privado — visível somente na agenda interna dos órgãos autorizados.
              </span>
            ) : (
              <span className="v4-event-meta">
                {event.status === 'draft'
                  ? 'Rascunho — publique o evento para ativar o link público automaticamente.'
                  : 'Página pública ainda não publicada.'}
              </span>
            )}
          </div>
        </div>

        <div className="v4-evmanage-link-actions">
          {showcase?.published && publicUrl ? (
            <>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => copyText(publicUrl, 'Link da página pública copiado!')}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  content_copy
                </span>
                <span>Copiar link</span>
              </button>
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="v4-btn-tonal"
                style={{ textDecoration: 'none' }}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  open_in_new
                </span>
                <span>Abrir página pública</span>
              </a>
            </>
          ) : (
            event.audience === 'all' &&
            !event.organization_quota_enabled &&
            event.status !== 'closed' &&
            event.status !== 'cancelled' && (
              <button
                type="button"
                className="v4-btn-primary"
                disabled={publishBusy}
                onClick={() => void publishPublicPageNow()}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  rocket_launch
                </span>
                <span>
                  {publishBusy
                    ? 'Publicando…'
                    : event.status === 'draft'
                      ? 'Publicar evento e página'
                      : 'Publicar página pública'}
                </span>
              </button>
            )
          )}
        </div>
      </section>

      {/* Two-Column Editor Grid (8 cols left + 4 cols sticky right) */}
      <section className="v4-evcreate-grid">
        {/* Left: Event Info, Schedule, Organizer & Credentialing */}
        <div className="v4-evcreate-col">
          {/* Card 1: Informações do evento */}
          <article className="v4-card">
            <h2 className="v4-profile-card-title" style={{ fontSize: '20px' }}>
              Informações do evento
            </h2>

            <div className="v4-form-grid-12">
              <div className="v4-col-12 v4-form-field">
                <label htmlFor="m-title">Título do evento</label>
                <input
                  id="m-title"
                  type="text"
                  maxLength={180}
                  className="v4-field-input is-editing"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="m-format">Formato</label>
                <span className="v4-doe-select-wrap" style={{ width: '100%' }}>
                  <select
                    id="m-format"
                    className="v4-doe-select"
                    value={eventFormat}
                    onChange={(e) => setEventFormat(e.target.value as FormatValue)}
                  >
                    <option value="presencial">Presencial</option>
                    <option value="online">Online</option>
                    <option value="hibrido">Híbrido</option>
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </span>
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="m-visibility">Visibilidade e inscrições</label>
                <span className="v4-doe-select-wrap" style={{ width: '100%' }}>
                  <select
                    id="m-visibility"
                    className="v4-doe-select"
                    value={visibilityMode}
                    onChange={(e) => setVisibilityMode(e.target.value as VisibilityMode)}
                  >
                    <option value="public_open">Público · Inscrições abertas</option>
                    <option value="private_open">Privado · Inscrições abertas</option>
                    <option value="closed">Inscrições encerradas</option>
                    {event.status === 'draft' && (
                      <option value="draft">Não publicado (Rascunho)</option>
                    )}
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </span>
              </div>

              <div className="v4-col-6 v4-form-field">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <label htmlFor="m-dates-summary">Data e horário</label>
                  <button
                    type="button"
                    className="v4-evmanage-text-btn"
                    onClick={() => setEditingDates((v) => !v)}
                  >
                    {editingDates ? 'Concluir datas' : 'Editar datas'}
                  </button>
                </div>
                <input
                  id="m-dates-summary"
                  type="text"
                  readOnly
                  className="v4-field-input"
                  value={formatDaysSummary(days)}
                  onClick={() => setEditingDates(true)}
                />
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="m-capacity">Limite de vagas</label>
                <input
                  id="m-capacity"
                  type="number"
                  min={1}
                  max={10000}
                  className="v4-field-input is-editing is-mono"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  placeholder="Sem limite"
                />
              </div>

              {editingDates && (
                <div className="v4-col-12 v4-evcreate-restricted-box">
                  <div className="v4-evcreate-subhead">
                    <span className="v4-field-label-text">Dias e horários do evento</span>
                    <button
                      type="button"
                      className="v4-evcreate-mini-btn"
                      onClick={() => {
                        const last = days[days.length - 1];
                        setDays((prev) => [
                          ...prev,
                          {
                            id: `day-${Date.now()}`,
                            date: nextIsoDay(last?.date ?? ''),
                            start: '09:00',
                            end: '17:00',
                          },
                        ]);
                      }}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        add
                      </span>
                      <span>Adicionar dia</span>
                    </button>
                  </div>

                  <div className="v4-evcreate-days-list">
                    {days.map((d, idx) => (
                      <div key={d.id} className="v4-evcreate-day-row">
                        <div className="v4-evcreate-day-badge-col">
                          <span className="v4-pill-tonal">Dia {idx + 1}</span>
                        </div>
                        <div className="v4-form-field v4-evcreate-day-date">
                          <label>Data</label>
                          <input
                            type="date"
                            className="v4-field-input is-editing"
                            value={d.date}
                            onChange={(e) =>
                              setDays((prev) =>
                                prev.map((row) =>
                                  row.id === d.id ? { ...row, date: e.target.value } : row,
                                ),
                              )
                            }
                          />
                        </div>
                        <div className="v4-form-field">
                          <label>Início</label>
                          <input
                            type="time"
                            className="v4-field-input is-editing is-mono"
                            value={d.start}
                            onChange={(e) =>
                              setDays((prev) =>
                                prev.map((row) =>
                                  row.id === d.id ? { ...row, start: e.target.value } : row,
                                ),
                              )
                            }
                          />
                        </div>
                        <div className="v4-form-field">
                          <label>Término</label>
                          <input
                            type="time"
                            className="v4-field-input is-editing is-mono"
                            value={d.end}
                            onChange={(e) =>
                              setDays((prev) =>
                                prev.map((row) =>
                                  row.id === d.id ? { ...row, end: e.target.value } : row,
                                ),
                              )
                            }
                          />
                        </div>
                        <div className="v4-evcreate-day-del">
                          <button
                            type="button"
                            className="v4-evcreate-icon-danger"
                            aria-label={`Remover Dia ${idx + 1}`}
                            onClick={() => {
                              if (days.length <= 1) return;
                              setDays((prev) => prev.filter((row) => row.id !== d.id));
                            }}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              delete
                            </span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {eventFormat !== 'online' && (
                <>
                  <div className="v4-col-6 v4-form-field">
                    <label htmlFor="m-venue-select">Local cadastrado</label>
                    <span className="v4-doe-select-wrap" style={{ width: '100%' }}>
                      <select
                        id="m-venue-select"
                        className="v4-doe-select"
                        value={selectedVenueId}
                        onChange={(e) => handleVenueChange(e.target.value)}
                      >
                        <option value="">Endereço personalizado</option>
                        {venues.map((v) => (
                          <option key={v.id} value={v.id}>
                            {venueDisplayName(v)}
                            {v.municipality ? ` — ${v.municipality}` : ''}
                          </option>
                        ))}
                      </select>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        expand_more
                      </span>
                    </span>
                  </div>

                  <div className="v4-col-6 v4-form-field">
                    <label htmlFor="m-venue-name">Nome do local</label>
                    <input
                      id="m-venue-name"
                      type="text"
                      maxLength={200}
                      className="v4-field-input is-editing"
                      value={venueName}
                      onChange={(e) => setVenueName(e.target.value)}
                    />
                  </div>

                  {selectedVenue ? (
                    <div className="v4-col-12 v4-venue-auto-box">
                      <div className="v4-venue-auto-head">
                        <div className="v4-venue-auto-title">
                          <span className="material-symbols-outlined" aria-hidden="true">
                            location_on
                          </span>
                          <strong>Endereço carregado do local cadastrado</strong>
                          <span className="v4-venue-auto-pill">Automático</span>
                        </div>
                        <button
                          type="button"
                          className="v4-text-link"
                          onClick={() => handleVenueChange('')}
                        >
                          Usar outro endereço
                        </button>
                      </div>
                      <p className="v4-venue-auto-addr">
                        {venueAddress || 'Endereço completo não informado no cadastro deste local.'}
                      </p>
                    </div>
                  ) : (
                    <div className="v4-col-12 v4-vform-divider-section">
                      <span className="v4-vform-sublabel">
                        Endereço personalizado do evento (busca por CEP)
                      </span>
                      <StructuredAddressFields
                        idPrefix="m-addr"
                        value={customAddress}
                        disabled={busy}
                        onChange={setCustomAddress}
                      />
                    </div>
                  )}
                </>
              )}

              {eventFormat !== 'presencial' && (
                <div className="v4-col-12 v4-form-field">
                  <label htmlFor="m-stream-url">Link da transmissão ou sala virtual</label>
                  <input
                    id="m-stream-url"
                    type="url"
                    maxLength={500}
                    className="v4-field-input is-editing is-mono"
                    value={streamUrl}
                    onChange={(e) => setStreamUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </div>
              )}

              {visibilityMode === 'private_open' && (
                <div className="v4-col-12 v4-evcreate-restricted-box">
                  <strong>Órgãos autorizados ({orgIds.length})</strong>
                  <div className="v4-evcreate-org-chips">
                    {organizations.map((org) => {
                      const checked = orgIds.includes(org.id);
                      return (
                        <label
                          key={org.id}
                          className={`v4-evcreate-check-pill${checked ? ' is-checked' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setOrgIds((prev) =>
                                prev.includes(org.id)
                                  ? prev.filter((oid) => oid !== org.id)
                                  : [...prev, org.id],
                              )
                            }
                          />
                          <span>
                            <strong>{org.code}</strong> · {org.name}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="v4-col-12 v4-form-field">
                <label htmlFor="m-about">Sobre o evento</label>
                <textarea
                  id="m-about"
                  rows={3}
                  maxLength={3000}
                  className="v4-field-input is-editing"
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                />
              </div>
            </div>
          </article>

          {/* Card 2: Programação por dia */}
          <article id="programacao-card" className="v4-card">
            <div className="v4-evcreate-subhead">
              <div>
                <h2 className="v4-profile-card-title" style={{ fontSize: '20px' }}>
                  Programação por dia
                </h2>
                <p className="v4-event-meta">Atividades exibidas na página pública</p>
              </div>

              <button type="button" className="v4-evcreate-mini-btn" onClick={openNewActivity}>
                <span className="material-symbols-outlined" aria-hidden="true">
                  add
                </span>
                <span>Adicionar atividade</span>
              </button>
            </div>

            {activities.length === 0 ? (
              <div className="v4-empty-box">
                Nenhuma atividade cadastrada ainda. Clique em “Adicionar atividade” para montar a
                grade do evento.
              </div>
            ) : (
              <div className="v4-evmanage-program-list">
                {activities.map((act) => {
                  const s = recifeDateTime(act.startsAt).slice(11, 16);
                  const e = recifeDateTime(act.endsAt).slice(11, 16);
                  const dayNum = dayNumberForActivity(act.startsAt);
                  return (
                    <div key={act.id} className="v4-evmanage-program-item">
                      <div className="v4-evmanage-program-copy">
                        <span className="v4-mono-meta" style={{ color: 'var(--v4-primary)' }}>
                          Dia {dayNum} · {s} – {e}
                          {act.room ? ` · ${act.room}` : ''}
                          {!act.visible ? ' · Interna' : ''}
                        </span>
                        <strong className="v4-evmanage-program-title">{act.title}</strong>
                        {act.speakers && <span className="v4-event-meta">{act.speakers}</span>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <button
                          type="button"
                          className="v4-evcreate-copy-icon"
                          aria-label={`Editar atividade ${act.title}`}
                          onClick={() => openEditActivity(act)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            edit
                          </span>
                        </button>
                        <button
                          type="button"
                          className="v4-evcreate-icon-danger"
                          aria-label={`Remover atividade ${act.title}`}
                          onClick={() => {
                            setActivities((prev) => prev.filter((item) => item.id !== act.id));
                            showToast('Atividade removida — clique em Salvar alterações');
                          }}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            delete
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </article>

          {/* Card 3: Organizador e contato (rodapé) */}
          <article className="v4-card">
            <h2 className="v4-profile-card-title">Organizador e contato (rodapé)</h2>

            <div className="v4-form-grid-12">
              <div className="v4-col-12 v4-form-field">
                <label htmlFor="m-organizer">Organizado por</label>
                <input
                  id="m-organizer"
                  type="text"
                  maxLength={180}
                  className="v4-field-input is-editing"
                  value={organizer}
                  onChange={(e) => setOrganizer(e.target.value)}
                />
              </div>

              <div className="v4-col-12 v4-form-field">
                <span className="v4-field-label-text">Logo do organizador</span>
                <div className="v4-evcreate-logo-row">
                  <div className="v4-evcreate-logo-thumb">
                    <img
                      src={organizerLogo || grgdLogo}
                      alt={organizerLogo ? 'Logo personalizada do organizador' : 'Logo padrão GRGD'}
                    />
                  </div>
                  <button
                    type="button"
                    className={`v4-evcreate-logo-btn${!organizerLogo ? ' is-active' : ''}`}
                    onClick={() => {
                      setOrganizerLogo(null);
                      showToast('Logo padrão da GRGD selecionada');
                    }}
                  >
                    Usar logo padrão da GRGD
                  </button>
                  <label className="v4-evcreate-logo-upload">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      upload_file
                    </span>
                    <span>Enviar outra logo</span>
                    <input
                      type="file"
                      accept=".png,.svg,.webp,image/png,image/svg+xml,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0];
                        e.currentTarget.value = '';
                        void handleLogoUpload(file);
                      }}
                    />
                  </label>
                </div>
                <p className="v4-evcreate-media-hint">
                  Tamanho ideal: 256 × 256 px (1:1) · Formatos aceitos: PNG (fundo transparente),
                  SVG ou WEBP (máx. 2 MB).
                </p>
              </div>

              <div className="v4-col-12 v4-vform-divider-section">
                <div className="v4-contacts-section-head">
                  <span className="v4-vform-sublabel">
                    Contatos para dúvidas (nome, telefone e e-mail)
                  </span>
                  <button
                    type="button"
                    className="v4-btn-tonal v4-btn-xs"
                    disabled={busy}
                    onClick={() => setContacts((old) => [...old, emptyContact()])}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      person_add
                    </span>
                    <span>Adicionar contato</span>
                  </button>
                </div>
                <ContactsRepeater
                  idPrefix="m-contact"
                  contacts={contacts}
                  disabled={busy}
                  onChange={setContacts}
                  nameLabel="Nome da pessoa / equipe"
                  namePlaceholder="Ex.: Equipe de Eventos GRGD"
                  phonePlaceholder="(81) 99999-0000"
                  emailPlaceholder="eventos.grgd@ati.pe.gov.br"
                />
              </div>
            </div>
          </article>

          {/* Card 4: Gerenciar credenciamento e Perfis Exclusivos */}
          <article id="credenciamento" className="v4-card">
            <div className="v4-evcreate-card-head">
              <div>
                <h2 className="v4-profile-card-title" style={{ fontSize: '20px' }}>
                  Gerenciar credenciamento
                </h2>
                <p className="v4-event-meta">
                  Configure o modo de presença no dia e os perfis com acesso exclusivo ao link do
                  validador.
                </p>
              </div>
              <button
                type="button"
                className="v4-btn-primary"
                onClick={() => {
                  setOpError('');
                  setOperatorModalOpen(true);
                }}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  person_add
                </span>
                <span>Novo perfil de credenciamento</span>
              </button>
            </div>

            {/* Credentialing Mode Cards */}
            <div className="v4-evcreate-cred-grid">
              {/* Mode 1: Check-in (Equipe / QR Code) */}
              <div
                className={`v4-evmanage-mode-card${ticketCheckInEnabled ? ' is-active' : ''}`}
              >
                <div className="v4-evcreate-url-head">
                  <strong>Check-in (Equipe / QR Code)</strong>
                  <button
                    type="button"
                    className={`v4-evmanage-status-pill${ticketCheckInEnabled ? ' is-success' : ''}`}
                    onClick={() => setTicketCheckInEnabled((v) => !v)}
                    title="Clique para ativar ou desativar este modo"
                  >
                    {ticketCheckInEnabled ? 'Ativo' : 'Disponível'}
                  </button>
                </div>
                <p className="v4-event-meta">
                  Link exclusivo para os perfis de recepção validarem QR Codes.
                </p>
                <div className="v4-evmanage-code-bar" title={validatorUrl}>
                  {validatorUrl}
                </div>
                <div className="v4-evmanage-mode-actions">
                  <button
                    type="button"
                    className="v4-btn-secondary"
                    style={{ padding: '6px 12px', fontSize: '12.5px' }}
                    onClick={() => copyText(validatorUrl, 'Link do validador copiado!')}
                  >
                    Copiar link
                  </button>
                  <button
                    type="button"
                    className="v4-btn-tonal"
                    style={{ padding: '6px 12px', fontSize: '12.5px' }}
                    onClick={() => {
                      setValidatorError('');
                      setValidatorResult(null);
                      setValidatorOpen(true);
                    }}
                  >
                    Abrir validador
                  </button>
                </div>
              </div>

              {/* Mode 2: Autocheckin (Tela 30s) */}
              <div
                className={`v4-evmanage-mode-card${rotatingAttendanceEnabled ? ' is-active' : ''}`}
              >
                <div className="v4-evcreate-url-head">
                  <strong>Autocheckin (Tela 30s)</strong>
                  <button
                    type="button"
                    className={`v4-evmanage-status-pill${rotatingAttendanceEnabled ? ' is-success' : ''}`}
                    onClick={() => setRotatingAttendanceEnabled((v) => !v)}
                    title="Clique para ativar ou desativar este modo"
                  >
                    {rotatingAttendanceEnabled ? 'Ativo' : 'Disponível'}
                  </button>
                </div>
                <p className="v4-event-meta">
                  Projeção com QR Code LDAP e código renovado a cada 30s.
                </p>
                <div className="v4-evmanage-code-bar" title={projectionUrl}>
                  {projectionUrl}
                </div>
                <div className="v4-evmanage-mode-actions">
                  <button
                    type="button"
                    className="v4-btn-secondary"
                    style={{ padding: '6px 12px', fontSize: '12.5px' }}
                    onClick={() => copyText(projectionUrl, 'Link do autocheckin copiado!')}
                  >
                    Copiar link
                  </button>
                  <button
                    type="button"
                    className="v4-btn-tonal"
                    style={{ padding: '6px 12px', fontSize: '12.5px' }}
                    disabled={projectingBusy || event.status !== 'open'}
                    onClick={() => void startProjection()}
                  >
                    {projectingBusy ? 'Abrindo…' : 'Projetar tela'}
                  </button>
                </div>

                {rotatingAttendanceEnabled && (
                  <label className="v4-evcreate-inline-check" style={{ paddingTop: '4px' }}>
                    <input
                      type="checkbox"
                      checked={presenceButtonEnabled}
                      disabled={presenceSwitchBusy}
                      onChange={() => void togglePresenceButton()}
                    />
                    <span style={{ fontSize: '12px', fontWeight: 500 }}>
                      Botão de confirmar presença habilitado para inscritos
                    </span>
                  </label>
                )}
              </div>
            </div>

            {/* Exclusive Operator Profiles List */}
            <div className="v4-evmanage-ops-wrap">
              <span className="v4-field-label-text">
                Perfis exclusivos com acesso apenas ao credenciamento ({operators.length})
              </span>

              {operators.length === 0 ? (
                <div className="v4-empty-box">
                  Nenhum perfil exclusivo de recepção cadastrado para este evento. Use “Novo perfil
                  de credenciamento” para gerar acessos restritos ao validador.
                </div>
              ) : (
                <div className="v4-evmanage-ops-list">
                  {operators.map((op) => (
                    <div key={op.id} className="v4-evmanage-op-row">
                      <div className="v4-evmanage-program-copy">
                        <strong className="v4-evmanage-program-title">
                          {op.station} ({op.operator_name})
                        </strong>
                        <span className="v4-event-meta">
                          {op.email} ·{' '}
                          {op.email_status === 'sent'
                            ? 'Enviada por e-mail'
                            : op.email_status === 'skipped'
                              ? 'Sem envio por e-mail'
                              : 'SMTP pendente — compartilhe manualmente'}{' '}
                          · Válida apenas para este evento
                        </span>
                      </div>

                      <div className="v4-evmanage-op-badges">
                        <span className="v4-provisional-pill">{op.display_code}</span>
                        <span className="v4-pill-tonal">Apenas Check-in</span>
                        <button
                          type="button"
                          className="v4-evcreate-icon-danger"
                          aria-label={`Revogar acesso de ${op.operator_name}`}
                          onClick={() => void revokeOperator(op.id)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            person_remove
                          </span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </article>
        </div>

        {/* Right: Sticky Visual Customization of Public Page */}
        <aside id="aparencia-card" className="v4-evcreate-aside" aria-label="Aparência da página pública">
          <article className="v4-card">
            <h2 className="v4-profile-card-title">Aparência da página pública</h2>

            {/* Cover Preview */}
            <div className="v4-form-field">
              <span className="v4-field-label-text">Capa horizontal</span>
              <div
                className="v4-evcreate-cover-box"
                style={{
                  borderRadius: '12px',
                  border: '1px solid var(--v4-outline-variant)',
                  ...(!coverImage
                    ? {
                        background:
                          bgMode === 'soft'
                            ? accent
                            : `linear-gradient(135deg, #071A3F 0%, ${accent} 100%)`,
                      }
                    : {}),
                }}
              >
                {coverImage ? (
                  <img src={coverImage} alt="Capa do evento" className="v4-evcreate-cover-img" />
                ) : (
                  <div className="v4-evcreate-cover-fallback">
                    <img src={grgdLogo} alt="" aria-hidden="true" />
                    <span>Capa institucional do evento</span>
                  </div>
                )}
              </div>

              <div className="v4-evmanage-cover-actions">
                <label className="v4-evcreate-logo-upload v4-evmanage-cover-upload">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    upload_file
                  </span>
                  <span>Alterar capa</span>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.currentTarget.files?.[0];
                      e.currentTarget.value = '';
                      void handleCoverUpload(file);
                    }}
                  />
                </label>
                {coverImage && (
                  <button
                    type="button"
                    className="v4-evmanage-remove-cover"
                    onClick={() => {
                      setCoverImage(null);
                      showToast('Capa removida — clique em Salvar alterações');
                    }}
                  >
                    Remover
                  </button>
                )}
              </div>
              <p className="v4-evcreate-media-hint">
                Tamanho ideal: 1920 × 1080 px (16:9) · Formatos aceitos: JPG, PNG ou WEBP (máx. 5
                MB).
              </p>
            </div>

            {/* Accent Color */}
            <div className="v4-evmanage-aside-divider">
              <span className="v4-field-label-text">Cor da identidade visual</span>
              <div className="v4-evcreate-swatches" role="group" aria-label="Cor da identidade visual">
                {ACCENT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-label={preset.label}
                    className={`v4-evcreate-swatch${accent.toLowerCase() === preset.hex.toLowerCase() ? ' is-active' : ''}`}
                    style={{ backgroundColor: preset.hex, width: '30px', height: '30px' }}
                    onClick={() => {
                      setAccent(preset.hex);
                      showToast(`Cor ${preset.label} selecionada`);
                    }}
                  />
                ))}
                <label className="v4-evcreate-color-picker">
                  <input
                    type="color"
                    aria-label="Cor personalizada"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                  />
                  <span>Outra cor</span>
                </label>
              </div>
            </div>

            {/* Background Mode */}
            <div className="v4-evmanage-aside-divider">
              <span className="v4-field-label-text">Topo da página pública</span>
              <div className="v4-evmanage-bg-grid">
                <button
                  type="button"
                  className={`v4-evcreate-logo-btn${bgMode === 'image' ? ' is-active' : ''}`}
                  onClick={() => {
                    setBgMode('image');
                    showToast('Topo: Capa como fundo do cabeçalho');
                  }}
                >
                  Capa no fundo
                </button>
                <button
                  type="button"
                  className={`v4-evcreate-logo-btn${bgMode === 'soft' ? ' is-active' : ''}`}
                  onClick={() => {
                    setBgMode('soft');
                    showToast('Topo: Cor da identidade visual');
                  }}
                >
                  Cor sólida
                </button>
              </div>
            </div>

            {/* Live real stats strip */}
            <div className="v4-evmanage-aside-divider">
              <div className="v4-evmanage-kpi-row">
                <div className="v4-evmanage-kpi-mini">
                  <span className="v4-event-meta">Inscritos</span>
                  <strong>
                    {event.occupied ?? 0}
                    {event.capacity != null ? ` / ${event.capacity}` : ''}
                  </strong>
                </div>
                <div className="v4-evmanage-kpi-mini">
                  <span className="v4-event-meta">Presentes</span>
                  <strong>{presentCount === null ? '—' : presentCount}</strong>
                </div>
              </div>
              <button
                type="button"
                className="v4-evmanage-text-btn"
                style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                onClick={onOpenRelatorios}
              >
                <span>Ver relatório completo do evento →</span>
              </button>
            </div>
          </article>
        </aside>
      </section>

      {/* Modal: Novo Perfil Exclusivo de Credenciamento (Exact Stitch V4) */}
      {operatorModalOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-cred-title"
        >
          <div className="v4-confirm-sheet" style={{ maxWidth: '520px' }}>
            <div className="v4-evcreate-pub-head" style={{ paddingBottom: '12px', borderBottom: '1px solid var(--v4-outline-variant)' }}>
              <div>
                <h3 id="modal-cred-title" className="v4-profile-card-title">
                  Novo perfil de credenciamento
                </h3>
                <p className="v4-event-meta" style={{ marginTop: '4px' }}>
                  Acesso exclusivo ao link do validador QR Code deste evento, sem acesso ao painel
                  administrativo.
                </p>
              </div>
              <button
                type="button"
                className="v4-evcreate-copy-icon"
                aria-label="Fechar"
                onClick={() => !opBusy && setOperatorModalOpen(false)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <ErrorNotice message={opError} />

            <form onSubmit={(e) => void handleCreateOperator(e)} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="v4-form-field">
                <label htmlFor="cred-station">Posto ou equipe de trabalho</label>
                <input
                  id="cred-station"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  className="v4-field-input is-editing"
                  value={opStation}
                  onChange={(e) => setOpStation(e.target.value)}
                  placeholder="Ex.: Equipe Recepção 01"
                />
              </div>

              <div className="v4-form-field">
                <label htmlFor="cred-name">Nome do operador</label>
                <input
                  id="cred-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={150}
                  className="v4-field-input is-editing"
                  value={opName}
                  onChange={(e) => setOpName(e.target.value)}
                  placeholder="Ex.: Lucas Ferreira"
                />
              </div>

              <div className="v4-form-field">
                <label htmlFor="cred-email">E-mail para envio do acesso</label>
                <input
                  id="cred-email"
                  type="email"
                  required
                  maxLength={254}
                  className="v4-field-input is-editing"
                  value={opEmail}
                  onChange={(e) => setOpEmail(e.target.value)}
                  placeholder="operador@ati.pe.gov.br"
                />
              </div>

              <div className="v4-provisional-box">
                <div className="v4-provisional-head">
                  <strong style={{ fontSize: '13px', color: 'var(--v4-on-surface)' }}>
                    Senha automática do evento
                  </strong>
                  <span className="v4-provisional-pill">{previewPasswordPattern(opName)}</span>
                </div>
                <span className="v4-event-meta">
                  Gerada automaticamente com as iniciais do operador + código único, visível para os
                  admins, enviada por e-mail e válida apenas para este evento.
                </span>
                <span className="v4-mono-meta" style={{ color: 'var(--v4-primary)', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                  {validatorUrl}
                </span>
              </div>

              <label className="v4-evcreate-inline-check">
                <input
                  type="checkbox"
                  checked={opNotify}
                  onChange={(e) => setOpNotify(e.target.checked)}
                />
                <span style={{ fontWeight: 500 }}>
                  Enviar link e senha do evento por e-mail ao operador
                </span>
              </label>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '8px',
                  paddingTop: '10px',
                  borderTop: '1px solid var(--v4-outline-variant)',
                }}
              >
                <button
                  type="button"
                  className="v4-btn-secondary"
                  disabled={opBusy}
                  onClick={() => setOperatorModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="v4-btn-primary" disabled={opBusy}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    check
                  </span>
                  <span>{opBusy ? 'Criando…' : 'Criar perfil e enviar senha'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Adicionar / Editar Atividade */}
      {activityModal && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-act-title"
        >
          <div className="v4-confirm-sheet" style={{ maxWidth: '520px' }}>
            <div className="v4-evcreate-pub-head" style={{ paddingBottom: '10px', borderBottom: '1px solid var(--v4-outline-variant)' }}>
              <h3 id="modal-act-title" className="v4-profile-card-title">
                {activityModal.mode === 'create' ? 'Adicionar atividade' : 'Editar atividade'}
              </h3>
              <button
                type="button"
                className="v4-evcreate-copy-icon"
                aria-label="Fechar"
                onClick={() => setActivityModal(null)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form onSubmit={commitActivityModal} className="v4-form-grid-12">
              <div className="v4-col-12 v4-form-field">
                <label htmlFor="act-day">Dia do evento</label>
                <span className="v4-doe-select-wrap" style={{ width: '100%' }}>
                  <select
                    id="act-day"
                    className="v4-doe-select"
                    value={activityModal.dayDate}
                    onChange={(e) => setActivityModal({ ...activityModal, dayDate: e.target.value })}
                  >
                    {days.map((d, idx) => (
                      <option key={d.id} value={d.date}>
                        Dia {idx + 1} · {d.date.split('-').reverse().join('/')} ({d.start}
                        {d.end ? ` às ${d.end}` : ''})
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </span>
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="act-start">Início</label>
                <input
                  id="act-start"
                  type="time"
                  required
                  className="v4-field-input is-editing is-mono"
                  value={activityModal.start}
                  onChange={(e) => setActivityModal({ ...activityModal, start: e.target.value })}
                />
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="act-end">Término</label>
                <input
                  id="act-end"
                  type="time"
                  required
                  className="v4-field-input is-editing is-mono"
                  value={activityModal.end}
                  onChange={(e) => setActivityModal({ ...activityModal, end: e.target.value })}
                />
              </div>

              <div className="v4-col-12 v4-form-field">
                <label htmlFor="act-title">Título da atividade</label>
                <input
                  id="act-title"
                  type="text"
                  required
                  maxLength={160}
                  className="v4-field-input is-editing"
                  value={activityModal.title}
                  onChange={(e) => setActivityModal({ ...activityModal, title: e.target.value })}
                  placeholder="Ex.: Abertura institucional"
                />
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="act-speakers">Palestrante(s)</label>
                <input
                  id="act-speakers"
                  type="text"
                  maxLength={240}
                  className="v4-field-input is-editing"
                  value={activityModal.speakers}
                  onChange={(e) => setActivityModal({ ...activityModal, speakers: e.target.value })}
                  placeholder="Opcional"
                />
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="act-room">Sala / Auditório</label>
                <input
                  id="act-room"
                  type="text"
                  maxLength={120}
                  className="v4-field-input is-editing"
                  value={activityModal.room}
                  onChange={(e) => setActivityModal({ ...activityModal, room: e.target.value })}
                  placeholder="Auditório Principal"
                />
              </div>

              <div className="v4-col-12">
                <label className="v4-evcreate-inline-check">
                  <input
                    type="checkbox"
                    checked={activityModal.visible}
                    onChange={(e) =>
                      setActivityModal({ ...activityModal, visible: e.target.checked })
                    }
                  />
                  <span>Exibir na página pública do evento</span>
                </label>
              </div>

              <div
                className="v4-col-12"
                style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px' }}
              >
                <button
                  type="button"
                  className="v4-btn-secondary"
                  onClick={() => setActivityModal(null)}
                >
                  Cancelar
                </button>
                <button type="submit" className="v4-btn-primary">
                  {activityModal.mode === 'create' ? 'Adicionar' : 'Aplicar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Validador Rápido de Ingresso (Check-in QR Code) */}
      {validatorOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-val-title"
        >
          <div className="v4-confirm-sheet" style={{ maxWidth: '480px' }}>
            <div className="v4-evcreate-pub-head" style={{ paddingBottom: '10px', borderBottom: '1px solid var(--v4-outline-variant)' }}>
              <div>
                <h3 id="modal-val-title" className="v4-profile-card-title">
                  Validador de ingresso (QR Code)
                </h3>
                <p className="v4-event-meta">
                  Leia o QR Code com um leitor ou cole o código <code>PRGD1:...</code> do inscrito.
                </p>
              </div>
              <button
                type="button"
                className="v4-evcreate-copy-icon"
                aria-label="Fechar"
                onClick={() => setValidatorOpen(false)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <ErrorNotice message={validatorError} />

            {validatorResult && (
              <div className="v4-evmanage-success-box" role="status">
                <strong>Inscrição confirmada</strong>
                <span>
                  {validatorResult.participant} · {validatorResult.eventTitle}
                </span>
              </div>
            )}

            <form onSubmit={(e) => void verifyTicketCode(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="v4-form-field">
                <label htmlFor="val-code-input">Código do ingresso</label>
                <input
                  id="val-code-input"
                  type="text"
                  maxLength={64}
                  autoComplete="off"
                  spellCheck={false}
                  className="v4-field-input is-editing is-mono"
                  value={ticketCodeInput}
                  onChange={(e) => setTicketCodeInput(e.target.value)}
                  placeholder="PRGD1:..."
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  className="v4-btn-secondary"
                  onClick={() => setValidatorOpen(false)}
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  className="v4-btn-primary"
                  disabled={validatorBusy || !ticketCodeInput.trim()}
                >
                  {validatorBusy ? 'Conferindo…' : 'Conferir ingresso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmar Descarte de Alterações (Exact Stitch V4) */}
      {discardOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-disc-ev-title"
        >
          <div className="v4-confirm-sheet">
            <div className="v4-ficha-header-card">
              <span className="v4-warning-badge" aria-hidden="true">
                <span className="material-symbols-outlined">warning</span>
              </span>
              <h3 id="modal-disc-ev-title" className="v4-agenda-row-title">
                Descartar alterações?
              </h3>
            </div>
            <p className="v4-event-meta">
              Você editou informações deste evento. Se sair sem salvar, todas as informações
              editadas serão perdidas.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => setDiscardOpen(false)}
              >
                Continuar editando
              </button>
              <button
                type="button"
                className="v4-btn-danger-solid"
                onClick={() => {
                  setDiscardOpen(false);
                  onBack();
                }}
              >
                Descartar e sair
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="v4-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
