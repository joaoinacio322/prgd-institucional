import { useEffect, useMemo, useRef, useState } from 'react';
import { api, catalogItems } from '../api';
import grgdLogo from '../assets/grgd-logo.png';
import type { AccessProfile, Context, Organization, Sector } from '../types';
import { profileLabels } from './AccessProfiles';
import ContactsRepeater, {
  cleanContactsForSave,
  emptyContact,
  type ContactEntry,
} from './ContactsRepeater';
import { prepareEventCover } from './event-cover';
import type { ShowcaseDraft } from './EventShowcaseView';
import { prepareOrgLogo } from './InstitutionFields';
import { ErrorNotice } from './Interface';
import { formatPhone } from './LocalizedInputs';
import StructuredAddressFields, {
  composeStructuredAddressLine,
  emptyStructuredAddress,
  type StructuredAddress,
} from './StructuredAddressFields';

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

type ActivityRow = {
  id: string;
  dayId: string;
  start: string;
  end: string;
  title: string;
  speakers: string;
  room: string;
};

type FormatValue = 'presencial' | 'online' | 'hibrido';
type CredMode = 'checkin' | 'autocheckin';
type BgMode = 'image' | 'soft';

const FORMAT_LABELS: Record<FormatValue, string> = {
  presencial: 'Presencial',
  online: 'Online',
  hibrido: 'Híbrido',
};

const ACCENT_PRESETS = [
  { id: 'primary', label: 'Azul Institucional', hex: '#0047C1' },
  { id: 'navy', label: 'Azul Marinho', hex: '#071A3F' },
  { id: 'cyan', label: 'Ciano', hex: '#0891B2' },
];

const AUDIENCE_PROFILES: AccessProfile[] = ['nsi_manager', 'grgd', 'admin'];

function slugify(text: string) {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 48)
      .replace(/^-|-$/g, '') || 'novo-evento'
  );
}

function defaultFutureDate(daysAhead = 7) {
  const now = new Date();
  now.setDate(now.getDate() + daysAhead);
  return now.toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
}

function nextIsoDay(iso: string) {
  const base = iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : defaultFutureDate(7);
  const d = new Date(`${base}T12:00:00-03:00`);
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
}

function formatDateShort(iso: string) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '--/--';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

function toRecifeInstant(date: string, time: string) {
  return new Date(`${date}T${time}:00-03:00`).toISOString();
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

export default function EventCreateV4({
  ctx,
  onClose,
  onSaved,
}: {
  ctx: Context;
  onClose: () => void;
  onSaved: (message: string, eventId: string) => void;
}) {
  // Catalog data (100% real from PostgreSQL)
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);

  // Card 1: Identificação e formato
  const [title, setTitle] = useState('');
  const [eventFormat, setEventFormat] = useState<FormatValue>('presencial');
  const [audience, setAudience] = useState<'all' | 'restricted'>('all');
  const [capacity, setCapacity] = useState('');
  const [regStatus, setRegStatus] = useState<'abertas' | 'fechadas'>('abertas');

  // Restricted audience options (when audience === 'restricted')
  const [orgSearch, setOrgSearch] = useState('');
  const [orgIds, setOrgIds] = useState<string[]>([]);
  const [sectorIds, setSectorIds] = useState<string[]>([]);
  const [eligibleProfiles, setEligibleProfiles] = useState<AccessProfile[]>([]);
  const [jobTitles, setJobTitles] = useState('');
  const [quotaEnabled, setQuotaEnabled] = useState(false);
  const [quotaByOrg, setQuotaByOrg] = useState<Record<string, string>>({});

  // Card 2: Data, horário e local
  const [days, setDays] = useState<DayRow[]>(() => [
    { id: 'day-1', date: defaultFutureDate(7), start: '08:30', end: '17:30' },
  ]);
  const [selectedVenueId, setSelectedVenueId] = useState('');
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [customAddress, setCustomAddress] = useState<StructuredAddress>(() =>
    emptyStructuredAddress(),
  );
  const [streamUrl, setStreamUrl] = useState('');

  // Card 3: Apresentação e programação por dia
  const [about, setAbout] = useState('');
  const [activeDayId, setActiveDayId] = useState('day-1');
  const [activities, setActivities] = useState<ActivityRow[]>([
    {
      id: crypto.randomUUID(),
      dayId: 'day-1',
      start: '08:30',
      end: '09:30',
      title: '',
      speakers: '',
      room: '',
    },
  ]);

  // Card 4: Organizador e contato (rodapé)
  const [organizer, setOrganizer] = useState('GRGD · Governo Digital de Pernambuco (ATI-PE)');
  const [organizerLogo, setOrganizerLogo] = useState<string | null>(null);
  const [contacts, setContacts] = useState<ContactEntry[]>(() => [emptyContact()]);

  // Card 5: Credenciamento no dia do evento
  const [credMode, setCredMode] = useState<CredMode>('checkin');

  // Right column: Visual customization & Cover
  const [coverImage, setCoverImage] = useState<string | null>(null);
  const [accent, setAccent] = useState('#0047C1');
  const [bgMode, setBgMode] = useState<BgMode>('image');
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Submission & UI feedback
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [capacityConfirmPublish, setCapacityConfirmPublish] = useState<boolean | null>(null);
  const [publishedModal, setPublishedModal] = useState<{
    id: string;
    slug: string | null;
    audience: 'all' | 'restricted';
    programWarning?: string;
  } | null>(null);

  const toastTimer = useRef<number | undefined>(undefined);
  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    Promise.all([
      catalogItems<VenueOption>('/api/locais'),
      catalogItems<Organization>('/api/orgaos'),
      api<{
        sectors: Array<{
          id: string;
          name: string;
          active: boolean;
          links: Array<{ sectorId: string; organizationId: string; organizationName: string }>;
        }>;
      }>('/api/setores-catalogo').then((res) =>
        (res.sectors ?? [])
          .filter((d) => d.active)
          .flatMap((d) =>
            d.links.map((l) => ({
              id: l.sectorId,
              organization_id: l.organizationId,
              organization_name: l.organizationName,
              name: d.name,
            })),
          ),
      ),
    ])
      .then(([v, o, s]) => {
        if (!active) return;
        setVenues(v);
        setOrganizations(o);
        setSectors(s);
        if (v.length > 0) {
          setSelectedVenueId(v[0].id);
          setVenueName(venueDisplayName(v[0]));
          setVenueAddress(venueFullAddress(v[0]));
        }
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedVenue = useMemo(
    () => (eventFormat === 'online' ? undefined : venues.find((v) => v.id === selectedVenueId)),
    [eventFormat, venues, selectedVenueId],
  );

  // Keep venue FK if name and address still match the catalog venue; otherwise treat as custom override
  const venueMatchesCatalog = Boolean(
    selectedVenue &&
      venueName.trim() === venueDisplayName(selectedVenue).trim() &&
      venueAddress.trim() === venueFullAddress(selectedVenue).trim(),
  );

  const exceedsVenueCapacity = Boolean(
    selectedVenue?.capacity != null &&
      capacity.trim() !== '' &&
      Number(capacity) > selectedVenue.capacity,
  );

  const isDirty = Boolean(
    title.trim() ||
      about.trim() ||
      capacity.trim() ||
      streamUrl.trim() ||
      contacts.some((c) => c.name.trim() || c.phone.trim() || c.email.trim()) ||
      customAddress.cep.trim() ||
      customAddress.street.trim() ||
      coverImage ||
      organizerLogo ||
      orgIds.length > 0 ||
      days.length > 1 ||
      activities.some((a) => a.title.trim() || a.speakers.trim() || a.room.trim()),
  );

  const previewTitle = title.trim() || 'Novo evento PRGD';
  const previewSlug = slugify(previewTitle);
  const previewUrl = `${window.location.origin}/eventos/${previewSlug}`;
  const previewDatesSummary = useMemo(() => {
    const parts = days.map(
      (d) => `${formatDateShort(d.date)} (${d.start || '08:30'}–${d.end || '17:30'})`,
    );
    return (days.length > 1 ? `${days.length} dias · ` : '') + parts.join(' · ');
  }, [days]);

  const previewPlace =
    eventFormat === 'online'
      ? 'Transmissão online — PRGD'
      : venueName.trim() || 'Local a definir';

  const previewVisibility = `${audience === 'all' ? 'Público' : 'Privado'} · ${
    capacity.trim() ? `${capacity.trim()} vagas` : 'Vagas abertas'
  }`;

  const activeDayActivities = useMemo(
    () => activities.filter((a) => a.dayId === activeDayId),
    [activities, activeDayId],
  );

  const filteredOrgs = useMemo(() => {
    const term = orgSearch.trim().toLowerCase();
    if (!term) return organizations;
    return organizations.filter(
      (o) => o.name.toLowerCase().includes(term) || o.code.toLowerCase().includes(term),
    );
  }, [organizations, orgSearch]);

  const availableSectors = useMemo(
    () => sectors.filter((s) => orgIds.includes(s.organization_id)),
    [sectors, orgIds],
  );

  function handleVenueSelect(nextId: string) {
    setSelectedVenueId(nextId);
    if (!nextId) {
      setVenueName('');
      setVenueAddress('');
      return;
    }
    const found = venues.find((v) => v.id === nextId);
    if (found) {
      setVenueName(venueDisplayName(found));
      setVenueAddress(venueFullAddress(found));
    }
  }

  function addDay() {
    const last = days[days.length - 1];
    const nextId = `day-${Date.now()}-${days.length + 1}`;
    const nextDate = nextIsoDay(last?.date ?? defaultFutureDate(7));
    const nextDay: DayRow = { id: nextId, date: nextDate, start: '09:00', end: '17:00' };
    setDays((prev) => [...prev, nextDay]);
    setActivities((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        dayId: nextId,
        start: '09:00',
        end: '10:30',
        title: '',
        speakers: '',
        room: '',
      },
    ]);
    setActiveDayId(nextId);
    showToast(`Dia ${days.length + 1} adicionado com horário próprio`);
  }

  function removeDay(dayId: string) {
    if (days.length <= 1) {
      showToast('O evento precisa ter pelo menos 1 dia');
      return;
    }
    const remaining = days.filter((d) => d.id !== dayId);
    setDays(remaining);
    setActivities((prev) => prev.filter((a) => a.dayId !== dayId));
    if (activeDayId === dayId && remaining[0]) {
      setActiveDayId(remaining[0].id);
    }
    showToast('Dia removido');
  }

  function updateDay(dayId: string, field: keyof Omit<DayRow, 'id'>, value: string) {
    setDays((prev) => prev.map((d) => (d.id === dayId ? { ...d, [field]: value } : d)));
  }

  function addActivity() {
    const currentDay = days.find((d) => d.id === activeDayId);
    setActivities((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        dayId: activeDayId,
        start: currentDay?.start || '09:00',
        end: currentDay?.end || '10:30',
        title: '',
        speakers: '',
        room: '',
      },
    ]);
    const dayIndex = days.findIndex((d) => d.id === activeDayId) + 1;
    showToast(`Atividade adicionada ao Dia ${dayIndex || 1}`);
  }

  function updateActivity(actId: string, field: keyof Omit<ActivityRow, 'id' | 'dayId'>, value: string) {
    setActivities((prev) => prev.map((a) => (a.id === actId ? { ...a, [field]: value } : a)));
  }

  function removeActivity(actId: string) {
    setActivities((prev) => prev.filter((a) => a.id !== actId));
  }

  function toggleOrganization(orgId: string) {
    setOrgIds((prev) => {
      const next = prev.includes(orgId) ? prev.filter((id) => id !== orgId) : [...prev, orgId];
      setSectorIds((old) =>
        old.filter((sId) => sectors.some((s) => s.id === sId && next.includes(s.organization_id))),
      );
      return next;
    });
  }

  async function handleCoverUpload(file: File | undefined) {
    if (!file) return;
    setUploadingMedia(true);
    setError('');
    try {
      const prepared = await prepareEventCover(file);
      setCoverImage(prepared);
      showToast('Imagem de capa atualizada na prévia');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleOrganizerLogoUpload(file: File | undefined) {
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
      showToast('Logo personalizada carregada');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploadingMedia(false);
    }
  }

  function copyUrl(urlToCopy: string) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(urlToCopy).catch(() => {});
    }
    showToast('Link da página pública copiado');
  }

  function requestBack() {
    if (busy) return;
    if (isDirty) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  }

  async function submitEvent(publish: boolean, capacityConfirmed = false) {
    if (busy || uploadingMedia) return;
    setError('');

    const cleanTitle = title.trim();
    const cleanAbout = about.trim();
    if (cleanTitle.length < 3) {
      setError('Informe o título do evento (mínimo 3 caracteres).');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (cleanAbout.length < 3) {
      setError('Preencha o campo "Sobre o evento" para descrever a apresentação do encontro.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (audience === 'restricted' && orgIds.length === 0) {
      setError('Para eventos privados, selecione ao menos um órgão autorizado.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (quotaEnabled) {
      const invalidQuota = orgIds.some((oId) => !/^[1-9]\d*$/.test(quotaByOrg[oId] || ''));
      const totalQuota = orgIds.reduce((sum, oId) => sum + Number(quotaByOrg[oId] || 0), 0);
      if (invalidQuota || (capacity.trim() !== '' && totalQuota > Number(capacity))) {
        setError('Informe uma cota positiva para cada órgão sem ultrapassar o limite de vagas.');
        return;
      }
    }
    if (capacity.trim() !== '' && (!/^[1-9]\d*$/.test(capacity.trim()) || Number(capacity) > 10000)) {
      setError('O limite de vagas deve ser um número inteiro entre 1 e 10.000.');
      return;
    }

    // Validate days & schedule
    const sortedDays = [...days].sort((a, b) => a.date.localeCompare(b.date));
    const uniqueDates = new Set(sortedDays.map((d) => d.date));
    if (sortedDays.some((d) => !d.date || !d.start) || uniqueDates.size !== sortedDays.length) {
      setError('Informe datas únicas e horário de início válidos para cada dia do evento.');
      return;
    }
    if (sortedDays.some((d) => d.end && d.end <= d.start)) {
      setError('O horário de término precisa ser posterior ao horário de início em todos os dias.');
      return;
    }

    const firstDay = sortedDays[0];
    const startsAt = toRecifeInstant(firstDay.date, firstDay.start);
    if (Date.parse(startsAt) <= Date.now()) {
      setError('A data e o horário de início do evento devem estar no futuro.');
      return;
    }

    if (eventFormat !== 'online' && !venueMatchesCatalog && venueName.trim().length < 3) {
      setError('Selecione um local cadastrado ou informe o nome do local (mínimo 3 caracteres).');
      return;
    }

    if (
      eventFormat !== 'presencial' &&
      streamUrl.trim() &&
      !/^https?:\/\/.+/i.test(streamUrl.trim())
    ) {
      setError('Informe um link de transmissão válido começando com http:// ou https://.');
      return;
    }

    if (exceedsVenueCapacity && !capacityConfirmed) {
      setCapacityConfirmPublish(publish);
      return;
    }

    // Build validated program activities
    const dayById = new Map(days.map((d) => [d.id, d]));
    const filledActivities = activities.filter((a) => a.title.trim().length > 0);
    const programPayload: {
      id: string;
      title: string;
      startsAt: string;
      endsAt: string;
      speakers: string;
      room: string;
      visible: boolean;
    }[] = [];

    for (const act of filledActivities) {
      const parentDay = dayById.get(act.dayId);
      if (!parentDay) continue;
      if (!act.start || !act.end || act.end <= act.start) {
        setError(
          `Confira os horários da atividade "${act.title.trim()}": o término deve ser posterior ao início.`,
        );
        return;
      }
      if (act.start < parentDay.start || (parentDay.end && act.end > parentDay.end)) {
        setError(
          `A atividade "${act.title.trim()}" precisa estar dentro do horário do dia (${parentDay.start} às ${parentDay.end || '23:59'}).`,
        );
        return;
      }
      programPayload.push({
        id: act.id,
        title: act.title.trim(),
        startsAt: toRecifeInstant(parentDay.date, act.start),
        endsAt: toRecifeInstant(parentDay.date, act.end),
        speakers: act.speakers.trim(),
        room: act.room.trim(),
        visible: true,
      });
    }

    const daySchedule = sortedDays.map((d) => ({
      startsAt: toRecifeInstant(d.date, d.start),
      endsAt: d.end ? toRecifeInstant(d.date, d.end) : null,
    }));

    const nowMs = Date.now();
    const registrationOpensAt =
      regStatus === 'abertas'
        ? new Date(nowMs - 60_000).toISOString()
        : new Date(nowMs - 120_000).toISOString();
    const registrationClosesAt =
      regStatus === 'abertas'
        ? startsAt
        : new Date(nowMs - 60_000).toISOString();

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
      : composeStructuredAddressLine(customAddress);

    const showcaseDraft: ShowcaseDraft = {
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
      map: null,
    };

    const basePayload = {
      title: cleanTitle,
      description: cleanAbout,
      startsAt,
      daySchedule,
      coverImage,
      venueId: eventFormat === 'online' ? null : venueMatchesCatalog ? selectedVenue!.id : null,
      eventFormat,
      ticketCheckInEnabled: credMode === 'checkin',
      rotatingAttendanceEnabled: credMode === 'autocheckin',
      registrationOpensAt,
      registrationClosesAt,
      location: eventFormat === 'online' ? 'Evento online' : venueName.trim(),
      venueAddress: eventFormat === 'online' ? null : effectiveVenueAddress || null,
      streamUrl: eventFormat === 'presencial' ? null : streamUrl.trim() || null,
      capacity: capacity.trim() === '' ? null : Number(capacity.trim()),
      audience,
      organizationIds: audience === 'restricted' ? orgIds : [],
      organizationQuotaEnabled: audience === 'restricted' && quotaEnabled,
      organizationQuotas:
        audience === 'restricted' && quotaEnabled
          ? orgIds.map((organizationId) => ({
              organizationId,
              capacity: Number(quotaByOrg[organizationId]),
            }))
          : [],
      sectorIds: audience === 'restricted' ? sectorIds : [],
      eligibleProfiles: audience === 'restricted' ? eligibleProfiles : [],
      jobTitles:
        audience === 'restricted'
          ? jobTitles
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
          : [],
      responsibleId: ctx.personId,
      ...(audience === 'all'
        ? {
            showcase: {
              draft: showcaseDraft,
              publish: publish && audience === 'all',
            },
          }
        : {}),
    };

    setBusy(true);
    setCapacityConfirmPublish(null);
    try {
      const created = await api<{ id: string; slug?: string }>(
        publish ? '/api/eventos/publicar' : '/api/eventos',
        publish ? basePayload : { ...basePayload, status: 'draft' as const },
      );

      let programWarning = '';
      if (programPayload.length > 0) {
        try {
          await api(`/api/eventos/${created.id}/programacao`, {
            expectedRevision: 0,
            activities: programPayload,
          });
        } catch (progErr) {
          programWarning = `Evento salvo, mas houve pendência na programação: ${(progErr as Error).message}`;
        }
      }

      if (publish) {
        setPublishedModal({
          id: created.id,
          slug: created.slug ?? null,
          audience,
          programWarning: programWarning || undefined,
        });
      } else {
        onSaved(
          programWarning || 'Rascunho do evento salvo com sucesso na Agenda de eventos.',
          created.id,
        );
      }
    } catch (e) {
      setError((e as Error).message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }

  const publishedPublicUrl = publishedModal?.slug
    ? `${window.location.origin}/eventos/${publishedModal.slug}`
    : null;

  return (
    <div className="v4-evcreate-hub">
      {/* Contextual Back & Editorial Header */}
      <section className="v4-evcreate-head-wrap">
        <button type="button" className="v4-back-link" onClick={requestBack}>
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Agenda de eventos</span>
        </button>

        <header className="v4-editorial-header">
          <div className="v4-editorial-left">
            <div className="v4-editorial-badges">
              <span className="v4-org-pill">Novo cadastro</span>
              <span className="v4-role-label">Eventos · Criar evento</span>
            </div>
            <h1 className="v4-editorial-title">Criar novo evento</h1>
            <p className="v4-editorial-subtitle">
              Preencha as informações abaixo para publicar o evento e gerar automaticamente sua
              página pública.
            </p>
          </div>

          <div className="v4-editorial-actions">
            <button
              type="button"
              className="v4-btn-secondary"
              disabled={busy || uploadingMedia}
              onClick={() => void submitEvent(false)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                save
              </span>
              <span>{busy ? 'Salvando…' : 'Salvar rascunho'}</span>
            </button>

            <button
              type="button"
              className="v4-btn-primary"
              disabled={busy || uploadingMedia}
              onClick={() => void submitEvent(true)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                rocket_launch
              </span>
              <span>{busy ? 'Publicando…' : 'Publicar e gerar página'}</span>
            </button>
          </div>
        </header>
      </section>

      <ErrorNotice message={error} />

      {/* Two-column Creation Workspace (8 cols form + 4 cols sticky preview) */}
      <section className="v4-evcreate-grid">
        {/* Left Column (8 cols) */}
        <div className="v4-evcreate-col">
          {/* Card 1: Identificação e formato */}
          <article className="v4-card">
            <div className="v4-evcreate-card-head">
              <div className="v4-evcreate-card-head-left">
                <span className="v4-evcreate-icon-box" aria-hidden="true">
                  <span className="material-symbols-outlined">badge</span>
                </span>
                <div>
                  <h2 className="v4-profile-card-title">1. Identificação e formato</h2>
                  <p className="v4-event-meta">
                    Define o título, o endereço da página pública e as regras de acesso.
                  </p>
                </div>
              </div>
              <span className="v4-evcreate-req-tag">Obrigatório</span>
            </div>

            <div className="v4-form-grid-12">
              <div className="v4-col-12 v4-form-field">
                <label htmlFor="ev-input-title">Título do evento</label>
                <input
                  id="ev-input-title"
                  type="text"
                  className="v4-field-input is-editing"
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Cibersegurança PE: Desafios e Soluções"
                />
              </div>

              <div className="v4-col-12 v4-form-field">
                <span className="v4-field-label-text">Formato do evento</span>
                <div className="v4-evcreate-format-grid" role="radiogroup" aria-label="Formato do evento">
                  {(
                    [
                      { value: 'presencial', label: 'Presencial', icon: 'location_on' },
                      { value: 'online', label: 'Online', icon: 'videocam' },
                      { value: 'hibrido', label: 'Híbrido', icon: 'hub' },
                    ] as const
                  ).map((opt) => {
                    const active = eventFormat === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`v4-evcreate-format-btn${active ? ' is-active' : ''}`}
                        onClick={() => setEventFormat(opt.value)}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          {opt.icon}
                        </span>
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="ev-input-visibility">Visibilidade</label>
                <span className="v4-doe-select-wrap" style={{ width: '100%' }}>
                  <select
                    id="ev-input-visibility"
                    className="v4-doe-select"
                    value={audience}
                    onChange={(e) => {
                      const next = e.target.value as 'all' | 'restricted';
                      setAudience(next);
                      if (next === 'all') setQuotaEnabled(false);
                    }}
                  >
                    <option value="all">Público — visível para todos</option>
                    <option value="restricted">Restrito — apenas órgãos selecionados</option>
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </span>
              </div>

              <div className="v4-col-6 v4-evcreate-cap-pair">
                <div className="v4-form-field">
                  <label htmlFor="ev-input-capacity">Limite de vagas</label>
                  <input
                    id="ev-input-capacity"
                    type="number"
                    min={1}
                    max={10000}
                    className="v4-field-input is-editing is-mono"
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    placeholder="Ex.: 200"
                  />
                </div>

                <div className="v4-form-field">
                  <label htmlFor="ev-input-reg-status">Inscrições</label>
                  <span className="v4-doe-select-wrap" style={{ width: '100%' }}>
                    <select
                      id="ev-input-reg-status"
                      className="v4-doe-select"
                      value={regStatus}
                      onChange={(e) => setRegStatus(e.target.value as 'abertas' | 'fechadas')}
                    >
                      <option value="abertas">Abertas</option>
                      <option value="fechadas">Fechadas</option>
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </span>
                </div>
              </div>

              {audience === 'restricted' && (
                <div className="v4-col-12 v4-evcreate-restricted-box">
                  <div className="v4-evcreate-restricted-head">
                    <div>
                      <strong>Órgãos autorizados a visualizar este evento ({orgIds.length})</strong>
                      <p className="v4-event-meta">
                        Selecione os órgãos estaduais que podem visualizar e inscrever participantes
                        neste evento privado.
                      </p>
                    </div>
                    <input
                      type="search"
                      className="v4-field-input is-editing"
                      style={{ maxWidth: '240px', padding: '7px 12px' }}
                      placeholder="Filtrar órgãos..."
                      value={orgSearch}
                      onChange={(e) => setOrgSearch(e.target.value)}
                    />
                  </div>

                  <div className="v4-evcreate-org-chips">
                    {filteredOrgs.map((org) => {
                      const checked = orgIds.includes(org.id);
                      return (
                        <label
                          key={org.id}
                          className={`v4-evcreate-check-pill${checked ? ' is-checked' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleOrganization(org.id)}
                          />
                          <span>
                            <strong>{org.code}</strong> · {org.name}
                          </span>
                        </label>
                      );
                    })}
                    {!catalogLoading && filteredOrgs.length === 0 && (
                      <span className="v4-event-meta">Nenhum órgão encontrado para este filtro.</span>
                    )}
                  </div>

                  {orgIds.length > 0 && (
                    <div className="v4-evcreate-restricted-extras">
                      <label className="v4-evcreate-inline-check">
                        <input
                          type="checkbox"
                          checked={quotaEnabled}
                          onChange={(e) => setQuotaEnabled(e.target.checked)}
                        />
                        <span>Definir cota de vagas por órgão</span>
                      </label>

                      {quotaEnabled && (
                        <div className="v4-form-grid-12" style={{ gap: '10px' }}>
                          {orgIds.map((oId) => {
                            const org = organizations.find((o) => o.id === oId);
                            if (!org) return null;
                            return (
                              <div key={oId} className="v4-col-4 v4-form-field">
                                <label htmlFor={`quota-${oId}`}>Vagas · {org.code}</label>
                                <input
                                  id={`quota-${oId}`}
                                  type="number"
                                  min={1}
                                  max={10000}
                                  className="v4-field-input is-editing is-mono"
                                  value={quotaByOrg[oId] || ''}
                                  onChange={(e) =>
                                    setQuotaByOrg((prev) => ({ ...prev, [oId]: e.target.value }))
                                  }
                                  placeholder="Qtd."
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {availableSectors.length > 0 && (
                        <details className="v4-evcreate-details">
                          <summary>
                            Restringir por setores ({sectorIds.length} selecionados) · opcional
                          </summary>
                          <div className="v4-evcreate-org-chips" style={{ marginTop: '8px' }}>
                            {availableSectors.map((sec) => {
                              const checked = sectorIds.includes(sec.id);
                              return (
                                <label
                                  key={sec.id}
                                  className={`v4-evcreate-check-pill${checked ? ' is-checked' : ''}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setSectorIds((prev) =>
                                        prev.includes(sec.id)
                                          ? prev.filter((id) => id !== sec.id)
                                          : [...prev, sec.id],
                                      )
                                    }
                                  />
                                  <span>
                                    {sec.organization_name} · {sec.name}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </details>
                      )}

                      <details className="v4-evcreate-details">
                        <summary>Perfis e cargos elegíveis · opcional</summary>
                        <div className="v4-evcreate-org-chips" style={{ marginTop: '8px' }}>
                          {AUDIENCE_PROFILES.map((prof) => {
                            const checked = eligibleProfiles.includes(prof);
                            return (
                              <label
                                key={prof}
                                className={`v4-evcreate-check-pill${checked ? ' is-checked' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setEligibleProfiles((prev) =>
                                      prev.includes(prof)
                                        ? prev.filter((p) => p !== prof)
                                        : [...prev, prof],
                                    )
                                  }
                                />
                                <span>{profileLabels[prof]}</span>
                              </label>
                            );
                          })}
                        </div>
                        <div className="v4-form-field" style={{ marginTop: '10px' }}>
                          <label htmlFor="ev-job-titles">Cargos permitidos (um por linha)</label>
                          <textarea
                            id="ev-job-titles"
                            rows={2}
                            className="v4-field-input is-editing"
                            value={jobTitles}
                            onChange={(e) => setJobTitles(e.target.value)}
                            placeholder="Ex.: Gestor de TIC"
                          />
                        </div>
                      </details>
                    </div>
                  )}
                </div>
              )}
            </div>
          </article>

          {/* Card 2: Data, horário e local */}
          <article className="v4-card">
            <div className="v4-evcreate-card-head">
              <div className="v4-evcreate-card-head-left">
                <span className="v4-evcreate-icon-box" aria-hidden="true">
                  <span className="material-symbols-outlined">calendar_month</span>
                </span>
                <div>
                  <h2 className="v4-profile-card-title">2. Data, horário e local</h2>
                  <p className="v4-event-meta">
                    Para eventos presenciais ou híbridos, o mapa “Como chegar” é gerado
                    automaticamente.
                  </p>
                </div>
              </div>
            </div>

            <div className="v4-evcreate-days-section">
              <div className="v4-evcreate-subhead">
                <span className="v4-field-label-text">Datas e horários por dia</span>
                <button type="button" className="v4-evcreate-mini-btn" onClick={addDay}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    add
                  </span>
                  <span>Adicionar dia</span>
                </button>
              </div>

              <div className="v4-evcreate-days-list">
                {days.map((day, idx) => (
                  <div key={day.id} className="v4-evcreate-day-row">
                    <div className="v4-evcreate-day-badge-col">
                      <span className="v4-pill-tonal">Dia {idx + 1}</span>
                    </div>

                    <div className="v4-form-field v4-evcreate-day-date">
                      <label htmlFor={`day-date-${day.id}`}>Data</label>
                      <input
                        id={`day-date-${day.id}`}
                        type="date"
                        className="v4-field-input is-editing"
                        value={day.date}
                        onChange={(e) => updateDay(day.id, 'date', e.target.value)}
                      />
                    </div>

                    <div className="v4-form-field v4-evcreate-day-time">
                      <label htmlFor={`day-start-${day.id}`}>Início</label>
                      <input
                        id={`day-start-${day.id}`}
                        type="time"
                        className="v4-field-input is-editing is-mono"
                        value={day.start}
                        onChange={(e) => updateDay(day.id, 'start', e.target.value)}
                      />
                    </div>

                    <div className="v4-form-field v4-evcreate-day-time">
                      <label htmlFor={`day-end-${day.id}`}>Término</label>
                      <input
                        id={`day-end-${day.id}`}
                        type="time"
                        className="v4-field-input is-editing is-mono"
                        value={day.end}
                        onChange={(e) => updateDay(day.id, 'end', e.target.value)}
                      />
                    </div>

                    <div className="v4-evcreate-day-del">
                      <button
                        type="button"
                        className="v4-evcreate-icon-danger"
                        aria-label={`Remover Dia ${idx + 1}`}
                        onClick={() => removeDay(day.id)}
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

            {eventFormat !== 'online' && (
              <div className="v4-form-grid-12" style={{ paddingTop: '4px' }}>
                <div className="v4-col-6 v4-form-field">
                  <label htmlFor="ev-venue-preset">Local cadastrado</label>
                  <span className="v4-doe-select-wrap" style={{ width: '100%' }}>
                    <select
                      id="ev-venue-preset"
                      className="v4-doe-select"
                      value={selectedVenueId}
                      onChange={(e) => handleVenueSelect(e.target.value)}
                    >
                      {venues.map((v) => (
                        <option key={v.id} value={v.id}>
                          {venueDisplayName(v)}
                          {v.municipality ? ` — ${v.municipality}` : ''}
                        </option>
                      ))}
                      <option value="">Outro endereço personalizado</option>
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </span>
                </div>

                <div className="v4-col-6 v4-form-field">
                  <label htmlFor="ev-venue-name">Nome exibido na página</label>
                  <input
                    id="ev-venue-name"
                    type="text"
                    maxLength={200}
                    className="v4-field-input is-editing"
                    value={venueName}
                    onChange={(e) => setVenueName(e.target.value)}
                    placeholder="Ex.: Auditório da ATI — Agência Estadual de TI"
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
                        onClick={() => handleVenueSelect('')}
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
                      idPrefix="ev-addr"
                      value={customAddress}
                      disabled={busy}
                      onChange={setCustomAddress}
                    />
                  </div>
                )}

                {exceedsVenueCapacity && selectedVenue?.capacity != null && (
                  <div className="v4-col-12 v4-evcreate-warn-banner" role="status">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      warning
                    </span>
                    <span>
                      O limite informado ({capacity} vagas) excede a capacidade cadastrada deste
                      local ({selectedVenue.capacity} lugares). Você poderá confirmar antes de
                      publicar.
                    </span>
                  </div>
                )}
              </div>
            )}

            {eventFormat !== 'presencial' && (
              <div className="v4-form-field" style={{ paddingTop: '4px' }}>
                <label htmlFor="ev-stream-url">Link da transmissão ou sala virtual</label>
                <input
                  id="ev-stream-url"
                  type="url"
                  maxLength={500}
                  className="v4-field-input is-editing is-mono"
                  value={streamUrl}
                  onChange={(e) => setStreamUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>
            )}
          </article>

          {/* Card 3: Apresentação e programação */}
          <article className="v4-card">
            <div className="v4-evcreate-card-head">
              <div className="v4-evcreate-card-head-left">
                <span className="v4-evcreate-icon-box" aria-hidden="true">
                  <span className="material-symbols-outlined">description</span>
                </span>
                <div>
                  <h2 className="v4-profile-card-title">
                    {days.length > 1
                      ? '3. Apresentação e programação por dia'
                      : '3. Apresentação e programação'}
                  </h2>
                  <p className="v4-event-meta">
                    {days.length > 1
                      ? 'Texto de apresentação e grade de atividades organizada por dia do evento.'
                      : 'Texto de apresentação e grade de atividades do evento.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="v4-form-field">
              <label htmlFor="ev-about">Sobre o evento</label>
              <textarea
                id="ev-about"
                rows={4}
                maxLength={3000}
                className="v4-field-input is-editing"
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                placeholder="Descreva os objetivos, público-alvo e temas principais do encontro..."
              />
            </div>

            <div className="v4-evcreate-program-section">
              <div className="v4-evcreate-subhead">
                <div className="v4-evcreate-day-tabs" role="tablist" aria-label="Dias da programação">
                  {days.length > 1 &&
                    days.map((d, idx) => {
                      const active = d.id === activeDayId;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`v4-evcreate-day-tab${active ? ' is-active' : ''}`}
                          onClick={() => setActiveDayId(d.id)}
                        >
                          Dia {idx + 1} · {formatDateShort(d.date)}
                        </button>
                      );
                    })}
                  <button type="button" className="v4-evcreate-dashed-btn" onClick={addDay}>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      add
                    </span>
                    <span>Adicionar dia</span>
                  </button>
                </div>

                <button type="button" className="v4-evcreate-mini-btn" onClick={addActivity}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    add
                  </span>
                  <span>Adicionar atividade</span>
                </button>
              </div>

              <div className="v4-evcreate-days-list">
                {activeDayActivities.map((act) => (
                  <div key={act.id} className="v4-evcreate-activity-row">
                    <div className="v4-evcreate-act-times">
                      <input
                        type="time"
                        aria-label="Início da atividade"
                        className="v4-field-input is-editing is-mono"
                        value={act.start}
                        onChange={(e) => updateActivity(act.id, 'start', e.target.value)}
                      />
                      <span className="v4-event-meta" aria-hidden="true">
                        –
                      </span>
                      <input
                        type="time"
                        aria-label="Término da atividade"
                        className="v4-field-input is-editing is-mono"
                        value={act.end}
                        onChange={(e) => updateActivity(act.id, 'end', e.target.value)}
                      />
                    </div>
                    <input
                      type="text"
                      aria-label="Atividade"
                      maxLength={160}
                      className="v4-field-input is-editing v4-evcreate-act-title"
                      value={act.title}
                      onChange={(e) => updateActivity(act.id, 'title', e.target.value)}
                      placeholder="Nome da atividade"
                    />
                    <input
                      type="text"
                      aria-label="Palestrante"
                      maxLength={240}
                      className="v4-field-input is-editing v4-evcreate-act-speaker"
                      value={act.speakers}
                      onChange={(e) => updateActivity(act.id, 'speakers', e.target.value)}
                      placeholder="Palestrante"
                    />
                    <input
                      type="text"
                      aria-label="Sala"
                      maxLength={120}
                      className="v4-field-input is-editing v4-evcreate-act-room"
                      value={act.room}
                      onChange={(e) => updateActivity(act.id, 'room', e.target.value)}
                      placeholder="Sala / Auditório"
                    />
                    <button
                      type="button"
                      className="v4-evcreate-icon-danger"
                      aria-label="Remover atividade"
                      onClick={() => removeActivity(act.id)}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        delete
                      </span>
                    </button>
                  </div>
                ))}

                {activeDayActivities.length === 0 && (
                  <p className="v4-event-meta" style={{ margin: '4px 0' }}>
                    Nenhuma atividade cadastrada para este dia. Clique em “Adicionar atividade” para
                    montar a programação.
                  </p>
                )}
              </div>
            </div>
          </article>

          {/* Card 4: Organizador e contato (rodapé) */}
          <article className="v4-card">
            <div className="v4-evcreate-card-head">
              <div className="v4-evcreate-card-head-left">
                <span className="v4-evcreate-icon-box" aria-hidden="true">
                  <span className="material-symbols-outlined">support_agent</span>
                </span>
                <div>
                  <h2 className="v4-profile-card-title">4. Organizador e contato (rodapé)</h2>
                  <p className="v4-event-meta">
                    Exibido no rodapé da página pública para dúvidas dos participantes.
                  </p>
                </div>
              </div>
            </div>

            <div className="v4-form-grid-12">
              <div className="v4-col-12 v4-form-field">
                <label htmlFor="ev-organizer">Organizado por</label>
                <input
                  id="ev-organizer"
                  type="text"
                  maxLength={180}
                  className="v4-field-input is-editing"
                  value={organizer}
                  onChange={(e) => setOrganizer(e.target.value)}
                  placeholder="GRGD · Governo Digital de Pernambuco (ATI-PE)"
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
                        void handleOrganizerLogoUpload(file);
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
                  idPrefix="ev-contact"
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

          {/* Card 5: Credenciamento no dia do evento */}
          <article className="v4-card">
            <div className="v4-evcreate-card-head">
              <div className="v4-evcreate-card-head-left">
                <span className="v4-evcreate-icon-box" aria-hidden="true">
                  <span className="material-symbols-outlined">qr_code_scanner</span>
                </span>
                <div>
                  <h2 className="v4-profile-card-title">5. Credenciamento no dia do evento</h2>
                  <p className="v4-event-meta">
                    Escolha como a presença dos participantes será confirmada no local.
                  </p>
                </div>
              </div>
            </div>

            <div className="v4-evcreate-cred-grid">
              <label
                className={`v4-evcreate-cred-card${credMode === 'checkin' ? ' is-active' : ''}`}
              >
                <input
                  type="radio"
                  name="cred-mode"
                  value="checkin"
                  checked={credMode === 'checkin'}
                  onChange={() => setCredMode('checkin')}
                />
                <div className="v4-evcreate-cred-copy">
                  <strong>Check-in pela equipe (QR Code)</strong>
                  <span>
                    Gera um link exclusivo para os perfis de recepção validarem o QR Code dos
                    inscritos.
                  </span>
                </div>
              </label>

              <label
                className={`v4-evcreate-cred-card${credMode === 'autocheckin' ? ' is-active' : ''}`}
              >
                <input
                  type="radio"
                  name="cred-mode"
                  value="autocheckin"
                  checked={credMode === 'autocheckin'}
                  onChange={() => setCredMode('autocheckin')}
                />
                <div className="v4-evcreate-cred-copy">
                  <strong>Autocheckin (Código de 30s)</strong>
                  <span>
                    Gera página de projeção com QR Code LDAP e código dinâmico renovado a cada 30
                    segundos.
                  </span>
                </div>
              </label>
            </div>
          </article>
        </div>

        {/* Right Column (4 cols): Sticky Live Preview & Visual Customization */}
        <aside className="v4-evcreate-aside" aria-label="Prévia e personalização da página pública">
          {/* Live URL Card */}
          <div className="v4-card" style={{ padding: '16px', gap: '10px' }}>
            <div className="v4-evcreate-url-head">
              <span className="v4-event-meta" style={{ fontWeight: 600 }}>
                {audience === 'all'
                  ? 'Link público gerado automaticamente'
                  : 'Evento privado · acesso restrito'}
              </span>
              <span className="v4-pill-tonal">{audience === 'all' ? 'Automático' : 'Privado'}</span>
            </div>
            <div className="v4-evcreate-url-box">
              <span className="v4-mono-meta" style={{ color: 'var(--v4-primary)' }} title={previewUrl}>
                {audience === 'all'
                  ? previewUrl
                  : 'Disponível somente na agenda interna dos órgãos selecionados'}
              </span>
              {audience === 'all' && (
                <button
                  type="button"
                  className="v4-evcreate-copy-icon"
                  aria-label="Copiar link"
                  onClick={() => copyUrl(previewUrl)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    content_copy
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Live Preview Card */}
          <div className="v4-evcreate-preview-card">
            <div className="v4-evcreate-preview-bar">
              <span>Prévia da página pública</span>
              <span className="v4-event-meta">Tempo real</span>
            </div>

            {/* Cover Upload Preview */}
            <div
              className="v4-evcreate-cover-box"
              style={
                !coverImage
                  ? {
                      background:
                        bgMode === 'soft'
                          ? accent
                          : `linear-gradient(135deg, #071A3F 0%, ${accent} 100%)`,
                    }
                  : undefined
              }
            >
              {coverImage ? (
                <img src={coverImage} alt="Prévia da capa do evento" className="v4-evcreate-cover-img" />
              ) : (
                <div className="v4-evcreate-cover-fallback">
                  <img src={grgdLogo} alt="" aria-hidden="true" />
                  <span>Capa institucional do evento</span>
                </div>
              )}

              <div className="v4-evcreate-cover-actions">
                {coverImage && (
                  <button
                    type="button"
                    className="v4-evcreate-cover-btn is-subtle"
                    onClick={() => {
                      setCoverImage(null);
                      showToast('Capa removida');
                    }}
                  >
                    Remover
                  </button>
                )}
                <label className="v4-evcreate-cover-btn">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    upload_file
                  </span>
                  <span>{coverImage ? 'Trocar capa' : 'Enviar capa'}</span>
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
              </div>
            </div>
            <div className="v4-evcreate-cover-hint">
              <span className="material-symbols-outlined" aria-hidden="true">
                info
              </span>
              <span>
                Capa ideal: 1920 × 1080 px (16:9) · Formatos aceitos: JPG, PNG ou WEBP (máx. 5 MB).
              </span>
            </div>

            {/* Miniature Public Hero Card Preview */}
            <div
              className={`v4-evcreate-preview-body${bgMode === 'image' ? ' is-tinted' : ''}`}
            >
              <div className="v4-evcreate-preview-meta-row">
                <span className="v4-pill-tonal">{FORMAT_LABELS[eventFormat]}</span>
                <span className="v4-event-meta">{previewVisibility}</span>
              </div>

              <h3 className="v4-evcreate-preview-title">{previewTitle}</h3>

              <div className="v4-evcreate-preview-info">
                <div className="v4-evcreate-preview-info-row">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    calendar_month
                  </span>
                  <span>{previewDatesSummary}</span>
                </div>
                <div className="v4-evcreate-preview-info-row">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {eventFormat === 'online' ? 'videocam' : 'location_on'}
                  </span>
                  <span>{previewPlace}</span>
                </div>
              </div>

              {regStatus === 'abertas' && (
                <div className="v4-evcreate-preview-cta" style={{ backgroundColor: accent }}>
                  Fazer inscrição
                </div>
              )}
            </div>

            {/* Visual Customization Controls */}
            <div className="v4-evcreate-custom-footer">
              <div className="v4-evcreate-custom-row">
                <span className="v4-field-label-text">Identidade visual</span>
                <div className="v4-evcreate-swatches" role="group" aria-label="Cor da identidade visual">
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-label={preset.label}
                      className={`v4-evcreate-swatch${accent.toLowerCase() === preset.hex.toLowerCase() ? ' is-active' : ''}`}
                      style={{ backgroundColor: preset.hex }}
                      onClick={() => {
                        setAccent(preset.hex);
                        showToast('Identidade visual aplicada à prévia');
                      }}
                    />
                  ))}
                  <label className="v4-evcreate-color-picker" title="Escolher cor personalizada">
                    <input
                      type="color"
                      aria-label="Cor personalizada"
                      value={accent}
                      onChange={(e) => {
                        setAccent(e.target.value);
                      }}
                    />
                    <span>Livre</span>
                  </label>
                </div>
              </div>

              <div className="v4-evcreate-custom-row">
                <span className="v4-field-label-text">Topo da página</span>
                <div className="v4-evcreate-seg-toggle">
                  <button
                    type="button"
                    className={bgMode === 'image' ? 'is-active' : ''}
                    onClick={() => setBgMode('image')}
                  >
                    Capa no fundo
                  </button>
                  <button
                    type="button"
                    className={bgMode === 'soft' ? 'is-active' : ''}
                    onClick={() => setBgMode('soft')}
                  >
                    Cor sólida
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </section>

      {/* Capacity Exceeds Venue Confirmation Modal */}
      {capacityConfirmPublish !== null && selectedVenue && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ev-cap-confirm-title"
        >
          <div className="v4-confirm-sheet">
            <div className="v4-ficha-header-card">
              <span className="v4-warning-badge" aria-hidden="true">
                <span className="material-symbols-outlined">warning</span>
              </span>
              <h2 id="ev-cap-confirm-title" className="v4-agenda-row-title">
                Vagas acima da capacidade do local
              </h2>
            </div>
            <p className="v4-event-meta">
              O limite informado ({capacity} vagas) ultrapassa a capacidade cadastrada para{' '}
              <strong>{venueDisplayName(selectedVenue)}</strong> ({selectedVenue.capacity}{' '}
              lugares). Deseja continuar mesmo assim?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => setCapacityConfirmPublish(null)}
              >
                Ajustar limite
              </button>
              <button
                type="button"
                className="v4-btn-primary"
                onClick={() => void submitEvent(capacityConfirmPublish, true)}
              >
                Confirmar e prosseguir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discard Unsaved Changes Modal */}
      {discardOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ev-discard-title"
        >
          <div className="v4-confirm-sheet">
            <div className="v4-ficha-header-card">
              <span className="v4-warning-badge" aria-hidden="true">
                <span className="material-symbols-outlined">warning</span>
              </span>
              <h2 id="ev-discard-title" className="v4-agenda-row-title">
                Descartar alterações?
              </h2>
            </div>
            <p className="v4-event-meta">
              Você preencheu informações para este novo evento. Se voltar agora sem salvar, os dados
              digitados serão perdidos.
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
                  onClose();
                }}
              >
                Descartar e sair
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Published Confirmation Modal (Exact Stitch V4) */}
      {publishedModal && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ev-pub-modal-title"
        >
          <div className="v4-confirm-sheet" style={{ maxWidth: '540px' }}>
            <div className="v4-evcreate-pub-head">
              <div className="v4-evcreate-card-head-left">
                <span className="v4-evcreate-icon-box" aria-hidden="true">
                  <span className="material-symbols-outlined">check_circle</span>
                </span>
                <div>
                  <h2 id="ev-pub-modal-title" className="v4-agenda-row-title">
                    Evento publicado com sucesso
                  </h2>
                  <p className="v4-event-meta">
                    {publishedPublicUrl
                      ? 'A página pública já está disponível para compartilhamento.'
                      : 'O evento privado já está disponível para os órgãos selecionados.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="v4-evcreate-copy-icon"
                aria-label="Fechar"
                onClick={() =>
                  onSaved('Evento publicado com sucesso.', publishedModal.id)
                }
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {publishedModal.programWarning && (
              <p className="v4-event-meta" style={{ color: '#BA1A1A' }}>
                {publishedModal.programWarning}
              </p>
            )}

            {publishedPublicUrl && (
              <div className="v4-evcreate-url-box">
                <span
                  className="v4-mono-meta"
                  style={{ color: 'var(--v4-primary)' }}
                  title={publishedPublicUrl}
                >
                  {publishedPublicUrl}
                </span>
                <button
                  type="button"
                  className="v4-btn-secondary"
                  style={{ padding: '5px 10px', fontSize: '12px' }}
                  onClick={() => copyUrl(publishedPublicUrl)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '15px' }}>
                    content_copy
                  </span>
                  <span>Copiar</span>
                </button>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() =>
                  onSaved('Evento publicado com sucesso.', publishedModal.id)
                }
              >
                Gerenciar evento
              </button>
              {publishedPublicUrl && (
                <a
                  href={publishedPublicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="v4-btn-primary"
                  style={{ textDecoration: 'none' }}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    open_in_new
                  </span>
                  <span>Abrir página pública</span>
                </a>
              )}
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
