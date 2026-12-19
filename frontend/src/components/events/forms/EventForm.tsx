import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Plus, Trash2, Save, User, Users, Ticket, Globe, ImagePlus } from 'lucide-react';
import type { Event, EventFormData, EventType, SprekerRol } from '../../../types/event';
import { EventRollenManager } from './EventRollenManager';
import { slugify } from '@/lib/ticketing';
import { websiteBannerUrl } from '@/lib/websiteBanner';

// ─── Types ────────────────────────────────────────────────────────────────────

interface SprekerForm {
  naam: string;
  email: string;
  telefoon: string;
  rol: SprekerRol;
  omschrijving: string;
  volgorde: number;
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface EventFormProps {
  event?: Event | null;
  defaultType?: EventType;
  onSave: (data: EventFormData) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ROL_OPTIONS: { value: SprekerRol; label: string }[] = [
  { value: 'spreker', label: 'Spreker' },
  { value: 'moderator', label: 'Moderator' },
  { value: 'panellid', label: 'panellid' },
];

// ─── Shared style tokens ──────────────────────────────────────────────────────

const inputClass =
  'border-slate-200 bg-white focus-visible:ring-[#041c3a]/30 focus-visible:border-[#041c3a] text-[#041c3a] placeholder:text-slate-400';
const labelClass = 'text-xs font-bold uppercase tracking-wider text-slate-500';

// ─── Section wrapper ──────────────────────────────────────────────────────────

function Section({
  icon,
  title,
  badge,
  action,
  children,
}: {
  icon?: React.ReactNode;
  title: string;
  badge?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-[#041c3a]/5 border-b border-slate-200">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#041c3a]">
          {icon && <span className="text-[#ed6425]">{icon}</span>}
          {title}
          {badge != null && badge > 0 && (
            <Badge className="ml-0.5 text-[10px] bg-[#ed6425] text-white border-0 px-1.5 py-0">
              {badge}
            </Badge>
          )}
        </div>
        {action}
      </div>
      <div className="p-4 bg-white space-y-4">{children}</div>
    </div>
  );
}

// ─── EventForm ────────────────────────────────────────────────────────────────

export function EventForm({
  event,
  defaultType,
  onSave,
  onCancel,
  loading,
}: EventFormProps) {
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user?.id ?? null);
    });
  }, []);

  const isAdmin = !!userId && !!event?.created_by && userId === event.created_by;

  const [type, setType] = useState<EventType>(event?.type ?? defaultType ?? 'event');
  const [titel, setTitel] = useState(event?.titel ?? '');
  const [beschrijvingWebsite, setBeschrijvingWebsite] = useState(event?.beschrijving_website ?? '');
  const [beschrijvingSociaal, setBeschrijvingSociaal] = useState(event?.beschrijving_sociaal ?? '');
  const [eventDatum, setEventDatum] = useState(event?.event_datum ?? '');
  const [locatie, setLocatie] = useState(event?.locatie ?? '');
  const [maxDeelnemers, setMaxDeelnemers] = useState(event?.max_deelnemers?.toString() ?? '');
  const [deurenOpen, setDeurenOpen] = useState(event?.deuren_open ?? '');
  const [startTijd, setStartTijd] = useState(event?.start_tijd ?? '');
  const [eindeTijd, setEindeTijd] = useState(event?.einde_tijd ?? '');
  // ── Ticketing (alle overige instellingen staan op /ticketing) ──
  const [ticketEnabled, setTicketEnabled] = useState(Boolean(event?.ticket_enabled));
  const [websiteVisible, setWebsiteVisible] = useState(Boolean(event?.website_visible));
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerRemoved, setBannerRemoved] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerObjectUrl, setBannerObjectUrl] = useState<string | null>(null);
  const bannerPreview = bannerObjectUrl
    ?? (bannerRemoved ? null : websiteBannerUrl(event?.website_banner_path));

  const chooseBanner = (file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setBannerError('Gebruik een JPG, PNG of WebP.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setBannerError('De banner mag maximaal 8 MB zijn.');
      return;
    }
    if (bannerObjectUrl) URL.revokeObjectURL(bannerObjectUrl);
    setBannerError(null);
    setBannerRemoved(false);
    setBannerFile(file);
    setBannerObjectUrl(URL.createObjectURL(file));
  };

  const clearBanner = () => {
    if (bannerObjectUrl) URL.revokeObjectURL(bannerObjectUrl);
    setBannerFile(null);
    setBannerObjectUrl(null);
    setBannerRemoved(true);
    setBannerError(null);
  };

  const [sprekers, setSprekers] = useState<SprekerForm[]>(
    event?.sprekers?.map((s) => ({
      naam: s.naam,
      email: s.email ?? '',
      telefoon: s.telefoon ?? '',
      rol: s.rol,
      omschrijving: s.omschrijving ?? '',
      volgorde: s.volgorde,
    })) ?? []
  );

  const addSpreker = () =>
    setSprekers((prev) => [
      ...prev,
      { naam: '', email: '', telefoon: '', rol: 'spreker', omschrijving: '', volgorde: prev.length },
    ]);

  const updateSpreker = (idx: number, field: keyof SprekerForm, value: string) =>
    setSprekers((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)));

  const removeSpreker = (idx: number) =>
    setSprekers((prev) => prev.filter((_, i) => i !== idx));

  const titelValid = titel.trim().length > 0;
  const maxDeelnemersValid = maxDeelnemers === '' || Number(maxDeelnemers) >= 0;
  const tijdVolgordeValid =
    !startTijd || !eindeTijd || eindeTijd > startTijd;
  const deurenValid =
    !deurenOpen || !startTijd || deurenOpen <= startTijd;
  const sprekerEmailsValid = sprekers.every(
    (s) => !s.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)
  );
  const sprekerNamenValid = sprekers.every((s) => s.naam.trim().length > 0);

  const formValid =
    titelValid &&
    maxDeelnemersValid &&
    tijdVolgordeValid &&
    deurenValid &&
    sprekerEmailsValid &&
    sprekerNamenValid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formValid) return;
    await onSave({
      type,
      titel: titel.trim(),
      beschrijving_website: beschrijvingWebsite || undefined,
      beschrijving_sociaal: beschrijvingSociaal || undefined,
      event_datum: eventDatum || undefined,
      locatie: locatie || undefined,
      max_deelnemers: maxDeelnemers ? Number(maxDeelnemers) : undefined,
      deuren_open: deurenOpen || undefined,
      start_tijd: startTijd || undefined,
      einde_tijd: eindeTijd || undefined,
      sprekers: sprekers.map((s, i) => ({ ...s, naam: s.naam.trim(), volgorde: i })),
      website_visible: websiteVisible,
      ...(bannerFile ? { website_banner_file: bannerFile } : {}),
      ...(bannerRemoved && !bannerFile ? { website_banner_path: null } : {}),
      // Enkel ticket_enabled (+ initieel een slug als er nog geen is) meesturen;
      // alle overige ticketing-instellingen worden beheerd op de Ticketing-pagina.
      ...((ticketEnabled || event?.ticket_enabled !== undefined) && {
        ticket_enabled: ticketEnabled,
        ...(ticketEnabled && !event?.ticket_slug && {
          ticket_slug: slugify(titel.trim()) || null,
        }),
      }),
    });
  };

  const typeOptions: { value: EventType; label: string; color: string; activeColor: string }[] = [
    {
      value: 'event',
      label: 'Event',
      color: 'border-slate-200 text-slate-600 hover:border-[#041c3a]/40',
      activeColor: 'bg-[#041c3a] text-white border-[#041c3a]',
    },
    {
      value: 'workshop',
      label: 'Workshop',
      color: 'border-slate-200 text-slate-600 hover:border-[#ed6425]/40',
      activeColor: 'bg-[#ed6425] text-white border-[#ed6425]',
    },
    {
      value: 'project',
      label: 'Project',
      color: 'border-slate-200 text-slate-600 hover:border-[#041c3a]/40',
      activeColor: 'bg-[#041c3a]/70 text-white border-[#041c3a]/70',
    },
  ];

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Type selector */}
      {!event && (
        <div className="space-y-2">
          <p className={labelClass}>Type evenement *</p>
          <div className="flex gap-2">
            {typeOptions.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setType(t.value)}
                className={`flex-1 py-2 px-3 rounded-lg border-2 text-sm font-bold tracking-wide transition-all ${
                  type === t.value ? t.activeColor : t.color
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Algemene informatie ── */}
      <Section title="Algemene informatie">
        <div className="space-y-1.5">
          <Label className={labelClass} htmlFor="titel">
            Titel *
          </Label>
          <Input
            id="titel"
            value={titel}
            onChange={(e) => setTitel(e.target.value)}
            placeholder="Naam van het evenement"
            required
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className={labelClass} htmlFor="datum">
              Datum
            </Label>
            <Input
              id="datum"
              type="date"
              value={eventDatum}
              onChange={(e) => setEventDatum(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={labelClass} htmlFor="locatie">
              Locatie
            </Label>
            <Input
              id="locatie"
              value={locatie}
              onChange={(e) => setLocatie(e.target.value)}
              placeholder="Zaal, gebouw, adres..."
              className={inputClass}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label className={labelClass} htmlFor="deuren">
              Deuren open
            </Label>
            <Input
              id="deuren"
              type="time"
              value={deurenOpen}
              onChange={(e) => setDeurenOpen(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={labelClass} htmlFor="start">
              Start
            </Label>
            <Input
              id="start"
              type="time"
              value={startTijd}
              onChange={(e) => setStartTijd(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={labelClass} htmlFor="einde">
              Einde
            </Label>
            <Input
              id="einde"
              type="time"
              value={eindeTijd}
              onChange={(e) => setEindeTijd(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        {!deurenValid && (
          <p className="text-xs text-red-500">Deuren open moet vóór of gelijk aan starttijd zijn.</p>
        )}
        {!tijdVolgordeValid && (
          <p className="text-xs text-red-500">Eindtijd moet na starttijd liggen.</p>
        )}
        <div className="space-y-1.5">
          <Label className={labelClass} htmlFor="max">
            Max. deelnemers
          </Label>
          <Input
            id="max"
            type="number"
            value={maxDeelnemers}
            onChange={(e) => setMaxDeelnemers(e.target.value)}
            placeholder="Onbeperkt"
            min="0"
            className={inputClass}
          />
          {!maxDeelnemersValid && (
            <p className="text-[11px] text-red-500">Max. deelnemers mag niet negatief zijn.</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label className={labelClass} htmlFor="bwebsite">
            Beschrijving website
          </Label>
          <Textarea
            id="bwebsite"
            value={beschrijvingWebsite}
            onChange={(e) => setBeschrijvingWebsite(e.target.value)}
            placeholder="Beschrijving voor de website..."
            rows={3}
            className={inputClass}
          />
        </div>

        <div className="space-y-1.5">
          <Label className={labelClass} htmlFor="bsociaal">
            Beschrijving sociale media
          </Label>
          <Textarea
            id="bsociaal"
            value={beschrijvingSociaal}
            onChange={(e) => setBeschrijvingSociaal(e.target.value)}
            placeholder="Korte tekst voor sociale media..."
            rows={2}
            className={inputClass}
          />
        </div>
      </Section>

      {/* ── Sprekers & rollen ── */}
      <Section
        icon={<User className="w-3.5 h-3.5" />}
        title="Sprekers & rollen"
        badge={sprekers.length}
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addSpreker}
            className="border-[#041c3a]/20 text-[#041c3a] hover:bg-[#041c3a] hover:text-white text-xs h-7"
          >
            <Plus className="w-3 h-3 mr-1" />
            Toevoegen
          </Button>
        }
      >
        {sprekers.length === 0 && (
          <p className="text-xs text-slate-400 text-center py-5 font-medium">
            Nog geen sprekers toegevoegd
          </p>
        )}
        <div className="space-y-3">
          {sprekers.map((spreker, idx) => (
            <div key={idx} className="border border-slate-200 rounded-lg p-3 space-y-3 bg-white">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-[#041c3a] flex items-center justify-center flex-shrink-0">
                  <User className="w-3 h-3 text-white" />
                </div>
                <span className="text-xs font-bold text-[#041c3a] uppercase tracking-wide">
                  Spreker {idx + 1}
                </span>
                <div className="flex-1" />
                <button
                  type="button"
                  onClick={() => removeSpreker(idx)}
                  className="text-slate-300 hover:text-red-500 transition-colors p-1 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className={labelClass}>Naam *</Label>
                  <Input
                    value={spreker.naam}
                    onChange={(e) => updateSpreker(idx, 'naam', e.target.value)}
                    placeholder="Volledige naam"
                    required
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <Label className={labelClass}>Rol</Label>
                  <Select
                    value={spreker.rol}
                    onValueChange={(v) => updateSpreker(idx, 'rol', v)}
                  >
                    <SelectTrigger className={inputClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROL_OPTIONS.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className={labelClass}>Email</Label>
                  <Input
                    type="email"
                    value={spreker.email}
                    onChange={(e) => updateSpreker(idx, 'email', e.target.value)}
                    placeholder="email@voorbeeld.be"
                    className={inputClass}
                  />
                  {spreker.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(spreker.email) && (
                    <p className="text-[11px] text-red-500">Ongeldig e-mailadres.</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className={labelClass}>Telefoon</Label>
                  <Input
                    value={spreker.telefoon}
                    onChange={(e) => updateSpreker(idx, 'telefoon', e.target.value)}
                    placeholder="+32..."
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className={labelClass}>Omschrijving</Label>
                <Textarea
                  value={spreker.omschrijving}
                  onChange={(e) => updateSpreker(idx, 'omschrijving', e.target.value)}
                  placeholder="Bio of omschrijving..."
                  rows={2}
                  className={inputClass}
                />
              </div>
            </div>
          ))}
        </div>
      </Section>



      {/* ── Crew — only shown when editing an existing event ── */}
      {event?.id && userId && (
        <Section icon={<Users className="w-3.5 h-3.5" />} title="Shiftenlijst">
          <EventRollenManager
            eventId={event.id}
            eventStatus={event.status}
            isAdmin={isAdmin}
            currentUserId={userId}
          />
        </Section>
      )}

      <Section icon={<Globe className="w-3.5 h-3.5" />} title="Website">
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={websiteVisible}
            onChange={(e) => setWebsiteVisible(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 accent-[#ed6425]"
          />
          <span className="text-sm font-medium text-[#041c3a]">
            Zichtbaar op de website
          </span>
        </label>
        <p className="text-xs text-slate-500 -mt-2 ml-7">
          Schakel in om dit event zichtbaar te maken op de website.
        </p>

        <div className="space-y-2 border-t border-slate-100 pt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Banner</p>
          {bannerPreview ? (
            <img
              src={bannerPreview}
              alt=""
              className="aspect-[2048/652] w-full rounded-lg object-cover bg-slate-100"
            />
          ) : (
            <div className="flex aspect-[2048/652] w-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-400">
              <ImagePlus className="h-5 w-5" />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#041c3a] hover:bg-slate-50">
              {bannerPreview ? 'Andere banner' : 'Banner uploaden'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) chooseBanner(file);
                }}
              />
            </label>
            {bannerPreview ? (
              <button
                type="button"
                className="text-xs font-semibold text-slate-500 hover:text-red-600"
                onClick={clearBanner}
              >
                Verwijderen
              </button>
            ) : null}
          </div>
          {bannerError ? <p className="text-[11px] text-red-500">{bannerError}</p> : null}
          <p className="text-xs text-slate-500">
            Deze foto komt op de memory wall. Een brede afbeelding (ongeveer 2000×650) werkt het best.
          </p>
        </div>
      </Section>

      {/* ── Ticketing (enkel aan/uit — alle instellingen op /ticketing) ── */}
      <Section icon={<Ticket className="w-3.5 h-3.5" />} title="Ticketing">
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={ticketEnabled}
            onChange={(e) => setTicketEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 accent-[#ed6425]"
          />
          <span className="text-sm font-medium text-[#041c3a]">
            Ticketing-systeem activeren (voor dit evenement)
          </span>
        </label>
        <p className="text-xs text-slate-500 -mt-2 ml-7">
          {ticketEnabled ? (
            <>
              Alles qua ticketing moet je nu instellen op de{' '}
              <Link to="/ticketing" className="font-semibold text-[#ed6425] hover:underline">
                Ticketing-pagina
              </Link>
              .
            </>
          ) : (
            <>
              Schakel in om dit event beschikbaar te maken onder de Ticketing-pagina en op de frontend.
            </>
          )}
        </p>
      </Section>

      {/* Actions */}
      <div className="flex gap-3 justify-end pt-2 pb-4">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={loading}
          className="border-slate-200 text-slate-600 hover:bg-slate-50"
        >
          Annuleren
        </Button>
        <Button
          type="submit"
          disabled={loading || !formValid}
          className="bg-[#041c3a] hover:bg-[#041c3a]/90 text-white gap-2 font-semibold"
        >
          <Save className="w-4 h-4" />
          {loading ? 'Opslaan...' : 'Concept opslaan'}
        </Button>
      </div>
    </form>
  );
}