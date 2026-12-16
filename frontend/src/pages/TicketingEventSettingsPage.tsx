import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ExternalLink,
  Loader2,
  Save,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RichTextEditor } from '@/components/mailing/RichTextEditor';
import { RichTextContent } from '@/components/ticketing/RichTextContent';
import { updateEventTicketing } from '@/hooks/useTicketing';
import { brusselsLocalToIso, formatEventDate, isoToBrusselsInput } from '@/lib/datetime';
import { isEmptyRichHtml, toEditorHtml } from '@/lib/richText';
import { supabase } from '@/lib/supabase';
import { isEventAcceptingRegistrations, slugify, ticketPublicPath } from '@/lib/ticketing';
import { EVENT_TYPE_LABELS, type Event } from '@/types/event';
import { cn } from '@/lib/utils';

type PreviewTab = 'homepage' | 'detail';

export default function TicketingEventSettingsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: qError } = await supabase
          .from('events')
          .select('*')
          .eq('id', id)
          .is('deleted_at', null)
          .maybeSingle();
        if (qError) throw qError;
        if (!cancelled) {
          setEvent((data as Event | null) ?? null);
          if (!data) setError('Evenement niet gevonden.');
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Kon evenement niet laden.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <AppLayout title="Ticketing-instellingen" subtitle="Laden…">
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-[#ed6425]" /> Instellingen laden…
        </div>
      </AppLayout>
    );
  }

  if (error || !event) {
    return (
      <AppLayout
        title="Ticketing-instellingen"
        subtitle={error ?? 'Evenement niet gevonden'}
        actions={
          <Button asChild variant="outline" className="h-8 border-slate-200 text-[#041c3a]">
            <Link to="/ticketing">
              <ArrowLeft className="h-3.5 w-3.5" /> Terug naar Ticketing
            </Link>
          </Button>
        }
      >
        <div className="rounded-xl border border-slate-200/80 bg-white px-6 py-12 text-center">
          <p className="text-sm font-semibold text-[#041c3a]">
            {error ?? 'Dit evenement bestaat niet of werd verwijderd.'}
          </p>
          <Button
            type="button"
            size="sm"
            className="mt-4 bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
            onClick={() => navigate('/ticketing')}
          >
            Terug naar Ticketing
          </Button>
        </div>
      </AppLayout>
    );
  }

  return <TicketingSettingsEditor key={event.id} event={event} onUpdated={setEvent} />;
}

function TicketingSettingsEditor({
  event,
  onUpdated,
}: {
  event: Event;
  onUpdated: (next: Event) => void;
}) {
  const [ticketIsOpen, setTicketIsOpen] = useState(Boolean(event.ticket_is_open));
  const [cvRequired, setCvRequired] = useState(event.cv_required !== false);
  const [waitlistEnabled, setWaitlistEnabled] = useState(Boolean(event.waitlist_enabled));
  const [ticketSlug, setTicketSlug] = useState(event.ticket_slug ?? slugify(event.titel));
  const [maxDeelnemers, setMaxDeelnemers] = useState(
    event.max_deelnemers != null ? String(event.max_deelnemers) : '',
  );
  const [regOpens, setRegOpens] = useState(isoToBrusselsInput(event.registration_opens_at));
  const [regCloses, setRegCloses] = useState(isoToBrusselsInput(event.registration_closes_at));

  const [ticketIntro, setTicketIntro] = useState(() => toEditorHtml(event.ticket_intro));
  const [ticketDescription, setTicketDescription] = useState(() =>
    toEditorHtml(event.ticket_description),
  );
  const [descResetKey, setDescResetKey] = useState(0);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('detail');
  const [saving, setSaving] = useState(false);

  const normalizedSlug = slugify(ticketSlug);
  const opensIso = brusselsLocalToIso(regOpens);
  const closesIso = brusselsLocalToIso(regCloses);
  const dateRangeInvalid =
    Boolean(opensIso && closesIso) &&
    new Date(closesIso!).getTime() <= new Date(opensIso!).getTime();
  const maxInvalid =
    maxDeelnemers.trim() !== '' &&
    (!Number.isFinite(Number(maxDeelnemers)) || Number(maxDeelnemers) < 0);
  const slugInvalid = normalizedSlug.length === 0;

  const previewOpen = isEventAcceptingRegistrations({
    ticket_enabled: true,
    ticket_is_open: ticketIsOpen,
    registration_opens_at: opensIso,
    registration_closes_at: closesIso,
  });

  const when = event.event_datum
    ? event.start_tijd
      ? `${event.event_datum}T${event.start_tijd}`
      : event.event_datum
    : null;

  function copyIntroToDescription() {
    setTicketDescription(ticketIntro);
    setDescResetKey((k) => k + 1);
    toast.success(
      'Tekst gekopieerd naar volledige beschrijving — je kunt de korte versie nu inkorten.',
    );
  }

  async function handleSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (slugInvalid || dateRangeInvalid || maxInvalid) return;

    setSaving(true);
    try {
      const nextPatch = {
        ticket_is_open: ticketIsOpen,
        cv_required: cvRequired,
        waitlist_enabled: waitlistEnabled,
        ticket_slug: normalizedSlug,
        max_deelnemers: maxDeelnemers.trim() === '' ? null : Math.floor(Number(maxDeelnemers)),
        registration_opens_at: opensIso,
        registration_closes_at: closesIso,
        ticket_intro: isEmptyRichHtml(ticketIntro) ? null : ticketIntro,
        ticket_description: isEmptyRichHtml(ticketDescription) ? null : ticketDescription,
      };
      await updateEventTicketing(event.id, nextPatch);
      onUpdated({
        ...event,
        ...nextPatch,
        max_deelnemers: nextPatch.max_deelnemers ?? undefined,
      });
      toast.success('Ticketing-instellingen opgeslagen');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Opslaan mislukt';
      if (msg.includes('ticket_description')) {
        toast.error(
          'Kolom ticket_description ontbreekt in Supabase. Voer database/migration-ticket-description.sql eerst uit.',
        );
      } else if (
        msg.includes('events_ticket_slug_unique') ||
        msg.toLowerCase().includes('duplicate')
      ) {
        toast.error('Deze publieke URI is al in gebruik door een ander event.');
      } else {
        toast.error(msg);
      }
    } finally {
      setSaving(false);
    }
  }

  const publicUrl = event.ticket_slug ? ticketPublicPath(event.ticket_slug) : null;

  return (
    <AppLayout
      title={event.titel}
      subtitle={`Ticketing-instellingen · /events/${normalizedSlug || '…'}`}
      actions={
        <div className="flex items-center gap-2">
          <Button
            asChild
            variant="outline"
            className="h-8 border-slate-200 text-[#041c3a] hover:bg-slate-50"
          >
            <Link to="/ticketing">
              <ArrowLeft className="h-3.5 w-3.5 text-slate-400" /> Terug
            </Link>
          </Button>
          {publicUrl && (
            <Button
              asChild
              variant="outline"
              className="h-8 border-slate-200 text-[#041c3a] hover:bg-slate-50"
            >
              <a href={publicUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" /> Bekijk pagina
              </a>
            </Button>
          )}
          <Button
            type="button"
            disabled={saving || slugInvalid || dateRangeInvalid || maxInvalid}
            onClick={() => void handleSave()}
            className="h-8 bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
          >
            {saving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Opslaan…
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" /> Opslaan
              </>
            )}
          </Button>
        </div>
      }
    >
      <form
        onSubmit={handleSave}
        className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px]"
      >
        {/* ── Linkerkolom: Teksten publieke pagina's + Live voorbeeld ── */}
        <div className="space-y-6">
          {/* Korte tekst (homepage) */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <div className="border-b border-slate-100 px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#041c3a]">
                    Korte tekst
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Dit verschijnt in de "bio" van de "kaart" op de ticketingpage, dus zo kort mogelijk houden. 
                  </p>
                </div>
              </div>
            </div>
            <div className="p-5">
              <RichTextEditor
                value={ticketIntro}
                resetKey={event.id}
                onChange={setTicketIntro}
                showVariables={false}
                compact
                defaultHeight={140}
                heightStorageKey="afc-ticket-intro-height"
                ariaLabel="Korte tekst voor homepage"
                placeholder="Korte teaser voor de overzichtskaart op de homepage…"
              />
            </div>
          </section>

          {/* Volledige tekst (eventpagina) */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#041c3a]">
                  Volledige tekst
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Deze tekst komt erop als er wordt doorgeklikt op het evenement. Hier mag dus lekker veel yap staan.
                </p>
              </div>
              {!isEmptyRichHtml(ticketIntro) && isEmptyRichHtml(ticketDescription) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={copyIntroToDescription}
                  className="h-8 border-slate-200 text-xs text-slate-600 hover:text-[#041c3a]"
                >
                  <ArrowDown className="h-3.5 w-3.5" /> Kopieer uit korte tekst
                </Button>
              )}
            </div>
            <div className="p-5">
              <RichTextEditor
                value={ticketDescription}
                resetKey={`${event.id}-${descResetKey}`}
                onChange={setTicketDescription}
                showVariables={false}
                defaultHeight={320}
                heightStorageKey="afc-ticket-description-height"
                ariaLabel="Volledige beschrijving voor inschrijvingspagina"
                placeholder="Uitgebreide beschrijving van het event, programma, sprekers, praktische info…"
              />
            </div>
          </section>

          {/* Live voorbeeld */}
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
              <div>
                <h2 className="text-sm font-semibold text-[#041c3a]">Voorbeeld</h2>
                <p className="text-xs text-slate-400">
                  Dit is een preview van wat iemand te zien krijgt. 
                </p>
              </div>
              <div
                role="tablist"
                aria-label="Voorbeeld weergave"
                className="inline-flex items-center rounded-lg border border-slate-200/80 bg-slate-50/70 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === 'homepage'}
                  onClick={() => setPreviewTab('homepage')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    previewTab === 'homepage'
                      ? 'bg-[#041c3a] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-[#041c3a]',
                  )}
                >
                  Homepage-kaart
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === 'detail'}
                  onClick={() => setPreviewTab('detail')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    previewTab === 'detail'
                      ? 'bg-[#041c3a] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-[#041c3a]',
                  )}
                >
                  Eventpagina
                </button>
              </div>
            </div>

            <div className="ticket-public min-h-0! p-6">
              {previewTab === 'homepage' ? (
                <article className="max-w-md rounded-[24px] border border-line bg-card p-6">
                  <p className="text-xs tracking-[0.18em] uppercase text-accent">
                    {previewOpen ? 'Open voor inschrijving' : 'Gesloten'}
                  </p>
                  <h3 className="serif mt-2.5 text-2xl">{event.titel}</h3>
                  <RichTextContent
                    content={ticketIntro || event.beschrijving_website}
                    fallback="Schrijf je in voor dit event."
                    className="mt-3 text-sm leading-6 text-muted"
                  />
                  {when && (
                    <p className="mt-4 text-xs text-muted">
                      Wanneer: <span className="text-ink">{formatEventDate(when)}</span>
                    </p>
                  )}
                </article>
              ) : (
                <div className="max-w-xl">
                  <p className="text-xs tracking-[0.18em] uppercase text-accent">
                    {previewOpen ? 'Inschrijfpagina' : 'Inschrijving gesloten'}
                  </p>
                  <h3 className="serif mt-3 text-3xl leading-[1.08]">{event.titel}</h3>
                  <RichTextContent
                    content={
                      !isEmptyRichHtml(ticketDescription)
                        ? ticketDescription
                        : ticketIntro || event.beschrijving_website
                    }
                    fallback="Schrijf je in voor dit event."
                    className="mt-4 text-[15px] leading-[1.7] text-muted"
                  />
                </div>
              )}
            </div>
          </section>
        </div>

        {/* ── Rechterkolom (sticky): Opties, Link, Capaciteit & Periode ── */}
        <div className="space-y-5 xl:sticky xl:top-24">
          {/* Status & inschrijvingsopties */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#041c3a]">Inschrijving & opties</h2>
              <div className="flex items-center gap-1.5">
                <span className="rounded border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  {EVENT_TYPE_LABELS[event.type]}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                    previewOpen
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                      : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      previewOpen ? 'bg-emerald-500' : 'bg-slate-400',
                    )}
                  />
                  {previewOpen ? 'Open' : 'Gesloten'}
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-100 px-5">
              <label className="flex cursor-pointer items-start gap-3 py-3.5">
                <input
                  type="checkbox"
                  checked={ticketIsOpen}
                  onChange={(e) => setTicketIsOpen(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#ed6425]"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#041c3a]">Inschrijvingen open</p>
                  <p className="text-xs text-slate-400">
                    Als dit aangevinkt is, is dit evenement zichtbaar + kunnen mensen zich inschrijven.
                  </p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-3 py-3.5">
                <input
                  type="checkbox"
                  checked={cvRequired}
                  onChange={(e) => setCvRequired(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#ed6425]"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#041c3a]">CV-upload verplicht</p>
                  <p className="text-xs text-slate-400">
                    Als dit aangevinkt is, moet iemand die zich inschrijft een (PDF) cv uploaden. (niet aangevinkt = cv upload niet zichtbaar)
                  </p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-3 py-3.5">
                <input
                  type="checkbox"
                  checked={waitlistEnabled}
                  onChange={(e) => setWaitlistEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#ed6425]"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#041c3a]">Wachtlijst bij volzet</p>
                  <p className="text-xs text-slate-400">
                    Als dit aangevinkt is, zal er een wachtlijst aangemaakt worden waar mensen zich op kunnen inschrijven nadat alle plaatsen volzet zijn.
                  </p>
                </div>
              </label>
            </div>
          </section>

          {/* Link, capaciteit & periode */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <div className="border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#041c3a]">Link, capaciteit & periode</h2>
            </div>

            <div className="space-y-4 p-5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="ticketing-slug" className="text-xs font-semibold text-slate-600">
                    Publieke URI
                  </Label>
                  <button
                    type="button"
                    onClick={() => setTicketSlug(slugify(event.titel))}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-[#041c3a]"
                  >
                    <Sparkles className="h-3 w-3" /> Uit titel
                  </button>
                </div>
                <div className="flex items-center overflow-hidden rounded-md border border-slate-200 bg-white focus-within:border-[#041c3a]/40 focus-within:ring-2 focus-within:ring-[#041c3a]/10">
                  <span className="select-none border-r border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs text-slate-400">
                    /events/
                  </span>
                  <input
                    id="ticketing-slug"
                    value={ticketSlug}
                    onChange={(e) => setTicketSlug(e.target.value)}
                    onBlur={() => setTicketSlug(slugify(ticketSlug))}
                    placeholder="the-art-of-risk-management"
                    className="h-9 min-w-0 flex-1 bg-transparent px-2.5 font-mono text-xs text-[#041c3a] outline-none placeholder:text-slate-400"
                  />
                </div>
                {slugInvalid && (
                  <p className="text-[11px] text-red-600">
                    Vul een geldige URI in (letters/cijfers).
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ticketing-max" className="text-xs font-semibold text-slate-600">
                  Max. deelnemers
                </Label>
                <Input
                  id="ticketing-max"
                  type="number"
                  min={0}
                  value={maxDeelnemers}
                  onChange={(e) => setMaxDeelnemers(e.target.value)}
                  placeholder="Onbeperkt"
                  className="h-9 border-slate-200 text-sm text-[#041c3a]"
                />
                {maxInvalid && (
                  <p className="text-[11px] text-red-600">Mag niet negatief zijn.</p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ticketing-opens" className="text-xs font-semibold text-slate-600">
                    Inschrijving opent
                  </Label>
                  <Input
                    id="ticketing-opens"
                    type="datetime-local"
                    value={regOpens}
                    onChange={(e) => setRegOpens(e.target.value)}
                    className="h-9 border-slate-200 text-sm text-[#041c3a]"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ticketing-closes" className="text-xs font-semibold text-slate-600">
                    Inschrijving sluit
                  </Label>
                  <Input
                    id="ticketing-closes"
                    type="datetime-local"
                    value={regCloses}
                    onChange={(e) => setRegCloses(e.target.value)}
                    className="h-9 border-slate-200 text-sm text-[#041c3a]"
                  />
                </div>
              </div>
              {dateRangeInvalid && (
                <p className="text-xs text-red-600">
                  Sluitingsdatum moet na de openingsdatum liggen.
                </p>
              )}
            </div>
          </section>
        </div>
      </form>
    </AppLayout>
  );
}
