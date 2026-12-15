import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { nl } from 'date-fns/locale';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  History,
  ListOrdered,
  Loader2,
  Mail,
  Send,
  TestTube2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { RichTextEditor } from '@/components/mailing/RichTextEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAcademicYears } from '@/hooks/useAcademicYears';
import {
  MAIL_VARIABLES,
  logMailing,
  sendBulkMail,
  sendTestMail,
  type MailAudience,
  type MailChunkResult,
  type MailLogEntry,
} from '@/lib/mail';

// ─── Types & constants ────────────────────────────────────────────────────────

type MailEvent = {
  id: string;
  titel: string;
  event_datum: string | null;
  locatie: string | null;
  start_tijd: string | null;
  academic_year_id: string;
};

type MailRecipient = {
  id: string;
  email: string | null;
  naam: string | null;
  voornaam: string | null;
  achternaam: string | null;
  bron: string;
  is_waitlisted: boolean | null;
  cancelled_at: string | null;
};

const SOURCE_LABELS: Record<string, string> = {
  afc_ticket: 'AFC Ticketing',
  tally: 'Tally',
  tickettailor: 'TicketTailor',
  ticket_tailor: 'TicketTailor',
  manueel: 'Manueel',
};

const DRAFT_KEY = 'afc-mailing-draft';

const TEMPLATES: { name: string; subject: string; html: string }[] = [
  {
    name: 'Herinnering',
    subject: 'Herinnering: {{event}} komt eraan!',
    html:
      '<p>Hallo {{voornaam}},</p><p>Nog even een herinnering: <strong>{{event}}</strong> vindt plaats op <strong>{{datum}}</strong> om {{starttijd}} in {{locatie}}.</p><p>We kijken ernaar uit je te zien!</p><p>Tot dan,<br>Het AFC Gent-team</p>',
  },
  {
    name: 'Praktische info',
    subject: 'Praktische info voor {{event}}',
    html:
      '<p>Hallo {{voornaam}},</p><p>Hieronder vind je alle praktische info voor <strong>{{event}}</strong>.</p><h3>Wanneer &amp; waar</h3><ul><li><p>Datum: {{datum}}</p></li><li><p>Start: {{starttijd}}</p></li><li><p>Locatie: {{locatie}}</p></li></ul><h3>Wat neem je mee?</h3><p>…</p><p>Tot dan!<br>Het AFC Gent-team</p>',
  },
  {
    name: 'Wachtlijst: plaats vrij',
    subject: 'Goed nieuws: er is een plaats vrij voor {{event}}',
    html:
      '<p>Hallo {{voornaam}},</p><p>Je stond op de wachtlijst voor <strong>{{event}}</strong> en er is een plaats vrijgekomen!</p><p>Laat ons zo snel mogelijk weten of je erbij bent door op deze mail te antwoorden.</p><p>Groetjes,<br>Het AFC Gent-team</p>',
  },
  {
    name: 'Bedankt voor je komst',
    subject: 'Bedankt voor je aanwezigheid op {{event}}',
    html:
      '<p>Hallo {{voornaam}},</p><p>Bedankt dat je erbij was op <strong>{{event}}</strong>! We hopen dat je een leuke en leerrijke avond had.</p><p>Hopelijk tot op een volgend event,<br>Het AFC Gent-team</p>',
  },
];

function fullName(r: MailRecipient) {
  return r.naam?.trim() || [r.voornaam, r.achternaam].filter(Boolean).join(' ').trim() || '—';
}

function previewHtml(html: string, event?: MailEvent) {
  const sample: Record<string, string> = Object.fromEntries(
    MAIL_VARIABLES.map((v) => [v.key, v.example]),
  );
  if (event) {
    sample.event = event.titel;
    if (event.event_datum) {
      sample.datum = format(new Date(event.event_datum), 'EEEE d MMMM yyyy', { locale: nl });
    }
    if (event.locatie) sample.locatie = event.locatie;
    if (event.start_tijd) sample.starttijd = event.start_tijd.slice(0, 5);
  }
  return html.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => sample[k.toLowerCase()] ?? m);
}

function loadDraft(): { subject: string; html: string } {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return { subject: '', html: '' };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function MailingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { years } = useAcademicYears();
  const currentYear = years.find((y) => y.is_huidig);

  const [yearId, setYearId] = useState<string>('');
  const [events, setEvents] = useState<MailEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventId, setEventId] = useState<string>(searchParams.get('event') ?? '');
  const [audience, setAudience] = useState<MailAudience>(
    searchParams.get('audience') === 'waitlist' ? 'waitlist' : 'confirmed',
  );

  const [registrations, setRegistrations] = useState<MailRecipient[]>([]);
  const [regsLoading, setRegsLoading] = useState(false);
  const [regsError, setRegsError] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [showList, setShowList] = useState(false);

  const [initialDraft] = useState(loadDraft);
  const [subject, setSubject] = useState(initialDraft.subject);
  const [html, setHtml] = useState(initialDraft.html);
  const [editorKey, setEditorKey] = useState(0);
  const [editorSeed, setEditorSeed] = useState(initialDraft.html);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastResult, setLastResult] = useState<MailChunkResult | null>(null);

  const [history, setHistory] = useState<MailLogEntry[]>([]);

  // Default academiejaar = huidig (of jaar van het event uit de URL)
  useEffect(() => {
    if (!yearId && currentYear) setYearId(currentYear.id);
  }, [currentYear, yearId]);

  // Events van het gekozen academiejaar
  useEffect(() => {
    if (!yearId) return;
    let cancelled = false;
    (async () => {
      setEventsLoading(true);
      const { data, error } = await supabase
        .from('events')
        .select('id, titel, event_datum, locatie, start_tijd, academic_year_id')
        .eq('academic_year_id', yearId)
        .is('deleted_at', null)
        .order('event_datum', { ascending: false, nullsFirst: false });
      if (cancelled) return;
      if (error) toast.error('Events laden mislukt: ' + error.message);
      const list = (data as MailEvent[]) ?? [];
      setEvents(list);
      setEventId((prev) => (prev && list.some((e) => e.id === prev) ? prev : (list[0]?.id ?? '')));
      setEventsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [yearId]);

  // Als het event uit de URL in een ander academiejaar zit: dat jaar selecteren.
  useEffect(() => {
    const fromUrl = searchParams.get('event');
    if (!fromUrl) return;
    (async () => {
      const { data } = await supabase
        .from('events')
        .select('academic_year_id')
        .eq('id', fromUrl)
        .maybeSingle();
      if (data?.academic_year_id) {
        setYearId(data.academic_year_id);
        setEventId(fromUrl);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Inschrijvingen van het gekozen event
  const fetchRegistrations = useCallback(async () => {
    if (!eventId) {
      setRegistrations([]);
      return;
    }
    setRegsLoading(true);
    setRegsError(null);
    const { data, error } = await supabase
      .from('registrations')
      .select('id, email, naam, voornaam, achternaam, bron, is_waitlisted, cancelled_at')
      .eq('event_id', eventId)
      .order('registered_at', { ascending: true });
    if (error) {
      setRegsError(error.message);
      setRegistrations([]);
    } else {
      setRegistrations((data as MailRecipient[]) ?? []);
    }
    setRegsLoading(false);
  }, [eventId]);

  const fetchHistory = useCallback(async () => {
    if (!eventId) {
      setHistory([]);
      return;
    }
    const { data, error } = await supabase
      .from('mail_log')
      .select('*')
      .eq('event_id', eventId)
      .order('created_at', { ascending: false })
      .limit(20);
    setHistory(error ? [] : ((data as MailLogEntry[]) ?? []));
  }, [eventId]);

  useEffect(() => {
    fetchRegistrations();
    fetchHistory();
    setExcluded(new Set());
    setSources([]);
    setLastResult(null);
  }, [fetchRegistrations, fetchHistory]);

  // URL synchroon houden (handig om te delen / terug te keren)
  useEffect(() => {
    const next = new URLSearchParams();
    if (eventId) next.set('event', eventId);
    next.set('audience', audience);
    setSearchParams(next, { replace: true });
  }, [eventId, audience, setSearchParams]);

  // Concept bewaren
  useEffect(() => {
    const t = setTimeout(() => {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ subject, html }));
    }, 400);
    return () => clearTimeout(t);
  }, [subject, html]);

  const event = events.find((e) => e.id === eventId);

  const active = useMemo(
    () => registrations.filter((r) => !r.cancelled_at && r.email),
    [registrations],
  );
  const confirmedAll = useMemo(() => active.filter((r) => !r.is_waitlisted), [active]);
  const waitlistAll = useMemo(() => active.filter((r) => r.is_waitlisted), [active]);
  const audienceAll = audience === 'waitlist' ? waitlistAll : confirmedAll;

  const availableSources = useMemo(
    () => [...new Set(audienceAll.map((r) => r.bron))].sort(),
    [audienceAll],
  );

  const recipients = useMemo(() => {
    const seen = new Set<string>();
    return audienceAll.filter((r) => {
      if (sources.length && !sources.includes(r.bron)) return false;
      const email = r.email!.trim().toLowerCase();
      if (seen.has(email)) return false;
      seen.add(email);
      return true;
    });
  }, [audienceAll, sources]);

  const selected = recipients.filter((r) => !excluded.has(r.id));
  const htmlEmpty = !html || html.replace(/<[^>]+>/g, '').trim().length === 0;
  const canSend = Boolean(eventId && subject.trim() && !htmlEmpty && selected.length > 0);

  function applyTemplate(t: (typeof TEMPLATES)[number]) {
    if (!htmlEmpty && !confirm('Je huidige tekst wordt vervangen door het sjabloon. Doorgaan?')) {
      return;
    }
    setSubject(t.subject);
    setHtml(t.html);
    setEditorSeed(t.html);
    setEditorKey((k) => k + 1);
  }

  function clearDraft() {
    if (!confirm('Onderwerp en bericht leegmaken?')) return;
    setSubject('');
    setHtml('');
    setEditorSeed('');
    setEditorKey((k) => k + 1);
  }

  function toggleSource(src: string) {
    setSources((prev) => (prev.includes(src) ? prev.filter((s) => s !== src) : [...prev, src]));
    setExcluded(new Set());
  }

  function toggleRecipient(id: string) {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleTest() {
    if (!subject.trim() || htmlEmpty) {
      toast.error('Vul eerst een onderwerp en bericht in.');
      return;
    }
    setTesting(true);
    try {
      await sendTestMail({ eventId: eventId || undefined, subject, html });
      const { data } = await supabase.auth.getUser();
      toast.success(`Testmail verstuurd naar ${data.user?.email ?? 'jezelf'}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Testmail mislukt');
    } finally {
      setTesting(false);
    }
  }

  async function handleSend() {
    setConfirmOpen(false);
    if (!canSend || !event) return;
    setSending(true);
    setLastResult(null);
    setProgress({ done: 0, total: selected.length });
    try {
      const result = await sendBulkMail(
        {
          eventId: event.id,
          audience,
          sources,
          registrationIds: selected.map((r) => r.id),
          subject: subject.trim(),
          html,
        },
        (done, total) => setProgress({ done, total }),
      );
      setLastResult(result);
      await logMailing({
        event_id: event.id,
        audience,
        sources,
        subject: subject.trim(),
        html,
        sent_count: result.sent,
        failed_count: result.failed,
      });
      fetchHistory();
      if (result.failed) {
        toast.warning(`${result.sent} verstuurd, ${result.failed} mislukt`);
      } else {
        toast.success(`${result.sent} mail${result.sent === 1 ? '' : 's'} verstuurd`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Versturen mislukt');
    } finally {
      setSending(false);
      setProgress(null);
    }
  }

  return (
    <AppLayout
      title="Mailing"
      subtitle="Stuur een mail naar iedereen die ingeschreven is of op de wachtlijst staat"
    >
      <div className="mx-auto grid max-w-screen-2xl gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* ── Links: opstellen ── */}
        <div className="space-y-6">
          {/* Stap 1: ontvangers */}
          <Card step={1} title="Naar wie?" icon={<Users className="h-4 w-4" />}>
            <div className="grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor="mail-year">Academiejaar</Label>
                <select
                  id="mail-year"
                  value={yearId}
                  onChange={(e) => {
                    setYearId(e.target.value);
                    setEventId('');
                  }}
                  className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.naam}
                      {y.is_huidig ? ' (huidig)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mail-event">Event</Label>
                <select
                  id="mail-event"
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                  disabled={eventsLoading || events.length === 0}
                  className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:opacity-60"
                >
                  {events.length === 0 && <option value="">Geen events in dit academiejaar</option>}
                  {events.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.titel}
                      {e.event_datum ? ` — ${format(new Date(e.event_datum), 'd MMM yyyy', { locale: nl })}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <AudienceButton
                active={audience === 'confirmed'}
                onClick={() => {
                  setAudience('confirmed');
                  setExcluded(new Set());
                  setSources([]);
                }}
                icon={<Users className="h-4 w-4" />}
                label="Ingeschrevenen"
                count={confirmedAll.length}
                tone="navy"
              />
              <AudienceButton
                active={audience === 'waitlist'}
                onClick={() => {
                  setAudience('waitlist');
                  setExcluded(new Set());
                  setSources([]);
                }}
                icon={<ListOrdered className="h-4 w-4" />}
                label="Wachtlijst"
                count={waitlistAll.length}
                tone="orange"
              />
            </div>

            {availableSources.length > 1 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Bron:</span>
                <Chip active={sources.length === 0} onClick={() => setSources([])}>
                  Alle
                </Chip>
                {availableSources.map((src) => (
                  <Chip key={src} active={sources.includes(src)} onClick={() => toggleSource(src)}>
                    {SOURCE_LABELS[src] ?? src}
                  </Chip>
                ))}
              </div>
            )}

            {regsError && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Inschrijvingen laden mislukt: {regsError}. Werd de ticketing-migratie al uitgevoerd?
                </span>
              </div>
            )}

            <div className="mt-4 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setShowList((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-sm"
              >
                <span className="font-semibold text-[#041c3a]">
                  {regsLoading ? (
                    <span className="inline-flex items-center gap-2 text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Ontvangers laden…
                    </span>
                  ) : (
                    <>
                      {selected.length} ontvanger{selected.length === 1 ? '' : 's'} geselecteerd
                      {excluded.size > 0 && (
                        <span className="ml-1 font-normal text-slate-400">({excluded.size} uitgesloten)</span>
                      )}
                    </>
                  )}
                </span>
                <span className="flex items-center gap-1 text-xs text-slate-500">
                  {showList ? 'Verberg lijst' : 'Toon lijst'}
                  {showList ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </span>
              </button>
              {showList && (
                <div className="max-h-72 overflow-y-auto border-t border-slate-100">
                  {recipients.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-slate-400">
                      Niemand in deze selectie.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {recipients.map((r) => (
                        <li key={r.id}>
                          <label className="flex cursor-pointer items-center gap-3 px-4 py-2 hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={!excluded.has(r.id)}
                              onChange={() => toggleRecipient(r.id)}
                              className="h-4 w-4 accent-[#ed6425]"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm text-[#041c3a]">{fullName(r)}</span>
                              <span className="block truncate text-xs text-slate-400">{r.email}</span>
                            </span>
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                              {SOURCE_LABELS[r.bron] ?? r.bron}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* Stap 2: bericht */}
          <Card step={2} title="Wat wil je zeggen?" icon={<Mail className="h-4 w-4" />}>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1 text-xs font-medium text-slate-500">
                <FileText className="h-3.5 w-3.5" /> Start van een sjabloon:
              </span>
              {TEMPLATES.map((t) => (
                <Chip key={t.name} onClick={() => applyTemplate(t)}>
                  {t.name}
                </Chip>
              ))}
              <button
                type="button"
                onClick={clearDraft}
                className="ml-auto text-xs text-slate-400 underline-offset-2 hover:text-red-500 hover:underline"
              >
                Leegmaken
              </button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mail-subject">Onderwerp</Label>
              <Input
                id="mail-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="bv. Praktische info voor {{event}}"
                className="h-10"
              />
            </div>

            <div className="mt-4 space-y-1.5">
              <Label>Bericht</Label>
              <RichTextEditor
                value={editorSeed}
                resetKey={editorKey}
                onChange={setHtml}
                placeholder="Typ hier je bericht… Gebruik de knoppen hierboven voor vet, lijstjes, links, …"
              />
              <p className="text-xs text-slate-400">
                Tip: met <strong>“Naam e.d. invoegen”</strong> zet je bv. de voornaam van elke
                ontvanger automatisch in de mail. Je concept wordt automatisch bewaard in deze browser.
              </p>
            </div>
          </Card>
        </div>

        {/* ── Rechts: preview + versturen ── */}
        <div className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <Card step={3} title="Controleren & versturen" icon={<Send className="h-4 w-4" />}>
            <p className="mb-2 text-xs font-medium text-slate-500">Voorbeeld (met voorbeeldgegevens)</p>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-[#f0f2f5] p-3">
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <div className="h-1 bg-[#ed6425]" />
                <div className="px-5 pt-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#ed6425]">AFC Gent</p>
                  <p className="mt-1 text-sm font-bold text-[#041c3a]">
                    {subject.trim() ? previewHtml(subject, event) : <span className="text-slate-300">Onderwerp…</span>}
                  </p>
                </div>
                <div className="max-h-[420px] overflow-y-auto px-5 py-4">
                  {htmlEmpty ? (
                    <p className="text-sm text-slate-300">Je bericht verschijnt hier…</p>
                  ) : (
                    <div
                      className="mail-preview"
                      dangerouslySetInnerHTML={{ __html: previewHtml(html, event) }}
                    />
                  )}
                </div>
                <div className="bg-[#041c3a] px-5 py-3 text-[11px] text-slate-300">
                  {event?.titel ?? 'Event'} · Academics for Companies Gent
                </div>
              </div>
            </div>

            <div className="mt-5 space-y-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 w-full"
                disabled={testing || sending || !subject.trim() || htmlEmpty}
                onClick={handleTest}
              >
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <TestTube2 className="h-4 w-4" />}
                Stuur eerst een testmail naar mezelf
              </Button>
              <Button
                type="button"
                className="h-11 w-full bg-[#ed6425] text-white hover:bg-[#d5571f]"
                disabled={!canSend || sending}
                onClick={() => setConfirmOpen(true)}
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Verstuur naar {selected.length} {audience === 'waitlist' ? 'op de wachtlijst' : 'ingeschrevenen'}
              </Button>
              {!canSend && !sending && (
                <p className="text-center text-xs text-slate-400">
                  {!eventId
                    ? 'Kies een event.'
                    : selected.length === 0
                      ? 'Er zijn geen ontvangers geselecteerd.'
                      : 'Vul een onderwerp en bericht in.'}
                </p>
              )}
            </div>

            {progress && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-slate-500">
                  <span>Bezig met versturen…</span>
                  <span>
                    {progress.done}/{progress.total}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-[#ed6425] transition-all"
                    style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">Sluit deze pagina niet tot het klaar is.</p>
              </div>
            )}

            {lastResult && (
              <div
                className={cn(
                  'mt-4 rounded-lg border px-3 py-2 text-sm',
                  lastResult.failed
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900',
                )}
              >
                <p className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4" />
                  {lastResult.sent} verstuurd{lastResult.failed ? `, ${lastResult.failed} mislukt` : ''}
                </p>
                {lastResult.failures.length > 0 && (
                  <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-xs">
                    {lastResult.failures.map((f) => (
                      <li key={f.email}>
                        {f.email}: {f.error}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>

          {history.length > 0 && (
            <Card title="Eerder verstuurd voor dit event" icon={<History className="h-4 w-4" />}>
              <ul className="space-y-2">
                {history.map((h) => (
                  <li key={h.id} className="rounded-lg border border-slate-100 px-3 py-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 truncate text-sm font-medium text-[#041c3a]">{h.subject}</p>
                      <button
                        type="button"
                        className="shrink-0 text-xs text-[#ed6425] hover:underline"
                        onClick={() => {
                          if (!htmlEmpty && !confirm('Huidige tekst vervangen door deze mail?')) return;
                          setSubject(h.subject);
                          setHtml(h.html);
                          setEditorSeed(h.html);
                          setEditorKey((k) => k + 1);
                        }}
                      >
                        Hergebruik
                      </button>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {format(new Date(h.created_at), 'd MMM yyyy HH:mm', { locale: nl })} ·{' '}
                      {h.audience === 'waitlist' ? 'wachtlijst' : 'ingeschrevenen'} · {h.sent_count} verstuurd
                      {h.failed_count ? `, ${h.failed_count} mislukt` : ''}
                      {h.sent_by_email ? ` · ${h.sent_by_email}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mail versturen?</AlertDialogTitle>
            <AlertDialogDescription>
              Je staat op het punt <strong>“{subject.trim()}”</strong> te versturen naar{' '}
              <strong>{selected.length}</strong>{' '}
              {audience === 'waitlist' ? 'personen op de wachtlijst' : 'ingeschrevenen'} van{' '}
              <strong>{event?.titel}</strong>. Dit kan niet ongedaan gemaakt worden.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleSend}
              className="bg-[#ed6425] text-white hover:bg-[#d5571f]"
            >
              Ja, verstuur
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}

// ─── Small UI pieces ──────────────────────────────────────────────────────────

function Card({
  step,
  title,
  icon,
  children,
}: {
  step?: number;
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
        {step ? (
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#041c3a] text-xs font-bold text-white">
            {step}
          </span>
        ) : (
          <span className="text-[#ed6425]">{icon}</span>
        )}
        <h2 className="text-sm font-bold text-[#041c3a]">{title}</h2>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function AudienceButton({
  active,
  onClick,
  icon,
  label,
  count,
  tone,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  count: number;
  tone: 'navy' | 'orange';
}) {
  const activeCls =
    tone === 'navy' ? 'border-[#041c3a] bg-[#041c3a] text-white' : 'border-[#ed6425] bg-[#ed6425] text-white';
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center justify-between rounded-xl border px-4 py-3 text-left transition',
        active ? activeCls : 'border-slate-200 text-slate-600 hover:bg-slate-50',
      )}
    >
      <span className="flex items-center gap-2 text-sm font-semibold">
        {icon} {label}
      </span>
      <span
        className={cn(
          'rounded-full px-2 py-0.5 text-xs font-bold',
          active ? 'bg-white/20' : 'bg-slate-100 text-slate-500',
        )}
      >
        {count}
      </span>
    </button>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-full border px-3 py-1 text-xs font-medium transition',
        active
          ? 'border-[#041c3a] bg-[#041c3a] text-white'
          : 'border-slate-200 bg-white text-slate-600 hover:border-[#041c3a]/40',
      )}
    >
      {children}
    </button>
  );
}
