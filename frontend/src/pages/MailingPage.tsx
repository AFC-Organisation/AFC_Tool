import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { nl } from 'date-fns/locale';
import {
  AlertCircle,
  Braces,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  History,
  Loader2,
  Mail,
  Maximize2,
  Monitor,
  PenLine,
  RotateCcw,
  Search,
  Send,
  SendHorizontal,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { RichTextEditor } from '@/components/mailing/RichTextEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { sanitizeRichHtml } from '@/lib/richText';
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

type PendingOverwrite = {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
};

type ViewTab = 'compose' | 'history';
type PreviewDevice = 'desktop' | 'mobile';

const SOURCE_LABELS: Record<string, string> = {
  afc_ticket: 'AFC Ticketing',
  tally: 'Tally',
  tickettailor: 'TicketTailor',
  ticket_tailor: 'TicketTailor',
  manueel: 'Manueel',
};

const DRAFT_KEY = 'afc-mailing-draft';

const TEMPLATES: { name: string; description: string; subject: string; html: string }[] = [
  {
    name: 'Herinnering',
    description: 'Korte reminder met datum, startuur en locatie',
    subject: 'Herinnering: {{event}} komt eraan!',
    html:
      '<p>Hallo {{voornaam}},</p><p>Nog even een herinnering: <strong>{{event}}</strong> vindt plaats op <strong>{{datum}}</strong> om {{starttijd}} in {{locatie}}.</p><p>We kijken ernaar uit je te zien!</p><p>Tot dan,<br>Het AFC Gent-team</p>',
  },
  {
    name: 'Praktische info',
    description: 'Overzicht met tijdstip, locatie en aandachtspunten',
    subject: 'Praktische info voor {{event}}',
    html:
      '<p>Hallo {{voornaam}},</p><p>Hieronder vind je alle praktische info voor <strong>{{event}}</strong>.</p><h3>Wanneer &amp; waar</h3><ul><li><p>Datum: {{datum}}</p></li><li><p>Start: {{starttijd}}</p></li><li><p>Locatie: {{locatie}}</p></li></ul><h3>Wat neem je mee?</h3><p>…</p><p>Tot dan!<br>Het AFC Gent-team</p>',
  },
  {
    name: 'Wachtlijst: plaats vrij',
    description: 'Bericht voor mensen op de wachtlijst bij een vrije plaats',
    subject: 'Goed nieuws: er is een plaats vrij voor {{event}}',
    html:
      '<p>Hallo {{voornaam}},</p><p>Je stond op de wachtlijst voor <strong>{{event}}</strong> en er is een plaats vrijgekomen!</p><p>Laat ons zo snel mogelijk weten of je erbij bent door op deze mail te antwoorden.</p><p>Met vriendelijke groeten,<br>Het AFC Gent-team</p>',
  },
  {
    name: 'Bedankt voor je komst',
    description: 'Bedankmail na afloop van een event',
    subject: 'Bedankt voor je aanwezigheid op {{event}}',
    html:
      '<p>Hallo {{voornaam}},</p><p>Bedankt dat je erbij was op <strong>{{event}}</strong>! We hopen dat je een leuke en leerrijke avond had.</p><p>Hopelijk tot op een volgend event,<br>Het AFC Gent-team</p>',
  },
];

function fullName(r: MailRecipient) {
  return r.naam?.trim() || [r.voornaam, r.achternaam].filter(Boolean).join(' ').trim() || '—';
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildSampleVars(event?: MailEvent): Record<string, string> {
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
  return sample;
}

function previewText(text: string, event?: MailEvent) {
  const sample = buildSampleVars(event);
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => sample[k.toLowerCase()] ?? m);
}

function previewHtml(html: string, event?: MailEvent) {
  const sample = buildSampleVars(event);
  const filled = html.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => {
    const val = sample[k.toLowerCase()];
    return val === undefined ? m : escapeHtml(val);
  });
  // De historiek komt uit de database en kan dus door een ander account geschreven zijn.
  return sanitizeRichHtml(filled);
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

  const [tab, setTab] = useState<ViewTab>('compose');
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
  const [recipientQuery, setRecipientQuery] = useState('');

  const [initialDraft] = useState(loadDraft);
  const [subject, setSubject] = useState(initialDraft.subject);
  const [html, setHtml] = useState(initialDraft.html);
  const [editorKey, setEditorKey] = useState(0);
  const [editorSeed, setEditorSeed] = useState(initialDraft.html);
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [expandedPreviewOpen, setExpandedPreviewOpen] = useState(false);
  const [inspectEntry, setInspectEntry] = useState<MailLogEntry | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingOverwrite | null>(null);
  const [sending, setSending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastResult, setLastResult] = useState<MailChunkResult | null>(null);

  const [history, setHistory] = useState<MailLogEntry[]>([]);

  const activeYearId = yearId || currentYear?.id || '';

  const resetEventSelection = useCallback(() => {
    setExcluded(new Set());
    setSources([]);
    setRecipientQuery('');
    setLastResult(null);
  }, []);

  const handleSelectEvent = useCallback(
    (nextEventId: string) => {
      setEventId(nextEventId);
      resetEventSelection();
    },
    [resetEventSelection],
  );

  // Events van het gekozen academiejaar
  useEffect(() => {
    if (!activeYearId) return;
    let cancelled = false;
    (async () => {
      setEventsLoading(true);
      const { data, error } = await supabase
        .from('events')
        .select('id, titel, event_datum, locatie, start_tijd, academic_year_id')
        .eq('academic_year_id', activeYearId)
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
  }, [activeYearId]);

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

  const fetchHistory = useCallback(async (targetEventId: string) => {
    if (!targetEventId) {
      setHistory([]);
      return;
    }
    const { data, error } = await supabase
      .from('mail_log')
      .select('*')
      .eq('event_id', targetEventId)
      .order('created_at', { ascending: false })
      .limit(25);
    setHistory(error ? [] : ((data as MailLogEntry[]) ?? []));
  }, []);

  // Inschrijvingen + verzendgeschiedenis van het gekozen event
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!eventId) {
        setRegistrations([]);
        setHistory([]);
        setRegsError(null);
        setRegsLoading(false);
        return;
      }
      setRegsLoading(true);
      setRegsError(null);
      const [regsRes, histRes] = await Promise.all([
        supabase
          .from('registrations')
          .select('id, email, naam, voornaam, achternaam, bron, is_waitlisted, cancelled_at')
          .eq('event_id', eventId)
          .order('registered_at', { ascending: true }),
        supabase
          .from('mail_log')
          .select('*')
          .eq('event_id', eventId)
          .order('created_at', { ascending: false })
          .limit(25),
      ]);
      if (cancelled) return;
      if (regsRes.error) {
        setRegsError(regsRes.error.message);
        setRegistrations([]);
      } else {
        setRegistrations((regsRes.data as MailRecipient[]) ?? []);
      }
      setHistory(histRes.error ? [] : ((histRes.data as MailLogEntry[]) ?? []));
      setRegsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId]);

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

  const filteredRecipients = useMemo(() => {
    const q = recipientQuery.trim().toLowerCase();
    if (!q) return recipients;
    return recipients.filter((r) => {
      const name = fullName(r).toLowerCase();
      const email = (r.email ?? '').toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }, [recipients, recipientQuery]);

  const selected = recipients.filter((r) => !excluded.has(r.id));
  const htmlEmpty = !html || html.replace(/<[^>]+>/g, '').trim().length === 0;
  const hasDraft = Boolean(subject.trim() || !htmlEmpty);
  const canSend = Boolean(eventId && subject.trim() && !htmlEmpty && selected.length > 0);

  const missingReason = !eventId
    ? 'Kies een event om te verzenden.'
    : selected.length === 0
      ? 'Selecteer minstens één ontvanger.'
      : !subject.trim()
        ? 'Vul een onderwerp in.'
        : htmlEmpty
          ? 'Schrijf een bericht.'
          : null;

  function loadContent(nextSubject: string, nextHtml: string) {
    setSubject(nextSubject);
    setHtml(nextHtml);
    setEditorSeed(nextHtml);
    setEditorKey((k) => k + 1);
  }

  function requestApplyTemplate(t: (typeof TEMPLATES)[number]) {
    const apply = () => loadContent(t.subject, t.html);
    if (!hasDraft) {
      apply();
      return;
    }
    setPendingOverwrite({
      title: `Sjabloon “${t.name}” laden?`,
      description: 'Het huidige onderwerp en bericht worden vervangen door dit sjabloon.',
      confirmLabel: 'Sjabloon laden',
      onConfirm: apply,
    });
  }

  function requestClearDraft() {
    if (!hasDraft) return;
    setPendingOverwrite({
      title: 'Concept leegmaken?',
      description: 'Het huidige onderwerp en bericht worden gewist.',
      confirmLabel: 'Leegmaken',
      destructive: true,
      onConfirm: () => loadContent('', ''),
    });
  }

  function requestReuseHistory(entry: MailLogEntry) {
    const reuse = () => {
      loadContent(entry.subject, entry.html);
      setTab('compose');
      setInspectEntry(null);
      toast.success('Bericht geladen in editor');
    };
    if (!hasDraft) {
      reuse();
      return;
    }
    setPendingOverwrite({
      title: 'Huidige tekst vervangen?',
      description: `Het huidige concept wordt vervangen door “${entry.subject}”.`,
      confirmLabel: 'Hergebruiken',
      onConfirm: reuse,
    });
  }

  function insertSubjectVariable(key: string) {
    const token = `{{${key}}}`;
    const input = subjectInputRef.current;
    if (!input) {
      setSubject((prev) => `${prev}${token}`);
      return;
    }
    const start = input.selectionStart ?? subject.length;
    const end = input.selectionEnd ?? subject.length;
    const next = `${subject.slice(0, start)}${token}${subject.slice(end)}`;
    setSubject(next);
    requestAnimationFrame(() => {
      input.focus();
      const pos = start + token.length;
      input.setSelectionRange(pos, pos);
    });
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

  function selectAllFiltered() {
    setExcluded((prev) => {
      const next = new Set(prev);
      for (const r of filteredRecipients) next.delete(r.id);
      return next;
    });
  }

  function deselectAllFiltered() {
    setExcluded((prev) => {
      const next = new Set(prev);
      for (const r of filteredRecipients) next.add(r.id);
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
      fetchHistory(event.id);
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

  const audienceLabel = audience === 'waitlist' ? 'Wachtlijst' : 'Ingeschrevenen';
  const renderedSubject = subject.trim() ? previewText(subject, event) : '';
  const renderedBody = htmlEmpty ? '' : previewHtml(html, event);

  return (
    <AppLayout
      title="Mailing"
      subtitle="Hier kun je een e-mail sturen naar iedereen die is inschreven of op de wachtlijst staat."
      actions={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-8 border-slate-200 text-[#041c3a] hover:bg-slate-50"
            disabled={testing || sending || !subject.trim() || htmlEmpty}
            onClick={handleTest}
            title="Stuur een testmail naar je eigen e-mailadres"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SendHorizontal className="h-3.5 w-3.5" />}
            Testmail
          </Button>
          <Button
            type="button"
            className="h-8 bg-[#ed6425] text-white hover:bg-[#d5571f]"
            disabled={!canSend || sending}
            onClick={() => setConfirmOpen(true)}
            title={missingReason ?? undefined}
          >
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>
              Versturen
              {selected.length > 0 && (
                <span className="ml-1 font-normal opacity-90 tabular-nums">({selected.length})</span>
              )}
            </span>
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* ── Werkbalk: tabs + conceptstatus ── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Mailing weergave"
            className="inline-flex items-center rounded-lg border border-slate-200/80 bg-white p-1 shadow-2xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'compose'}
              onClick={() => setTab('compose')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab === 'compose'
                  ? 'bg-[#041c3a] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-[#041c3a]',
              )}
            >
              <PenLine className="h-3.5 w-3.5" />
              Opstellen
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              onClick={() => setTab('history')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab === 'history'
                  ? 'bg-[#041c3a] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-[#041c3a]',
              )}
            >
              <History className="h-3.5 w-3.5" />
              Verzonden
              {history.length > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                    tab === 'history' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600',
                  )}
                >
                  {history.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            {event && (
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-[#ed6425]" />
                <span className="max-w-[260px] truncate font-medium text-slate-600">{event.titel}</span>
              </span>
            )}
            {hasDraft && <span className="text-[11px] text-slate-400">Concept lokaal bewaard</span>}
          </div>
        </div>

        {/* ── Voortgangs- / resultaatbalk bij verzenden ── */}
        {progress && (
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-2xs">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 font-medium text-[#041c3a]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ed6425]" />
                Bezig met verzenden… Sluit deze pagina niet tot alle mails verzonden zijn.
              </span>
              <span className="font-semibold text-[#041c3a] tabular-nums">
                {progress.done} / {progress.total}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#ed6425] transition-all duration-300"
                style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }}
              />
            </div>
          </div>
        )}

        {lastResult && !progress && (
          <div
            className={cn(
              'rounded-xl border px-4 py-3 text-sm',
              lastResult.failed
                ? 'border-amber-200 bg-amber-50/80 text-amber-950'
                : 'border-emerald-200 bg-emerald-50/80 text-emerald-950',
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {lastResult.failed ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                )}
                <div>
                  <p className="font-semibold">
                    {lastResult.sent} mail{lastResult.sent === 1 ? '' : 's'} verstuurd
                    {lastResult.failed ? `, ${lastResult.failed} mislukt` : ''}
                  </p>
                  {lastResult.failures.length > 0 && (
                    <ul className="mt-1.5 max-h-28 list-disc space-y-0.5 overflow-y-auto pl-4 text-xs opacity-90">
                      {lastResult.failures.map((f) => (
                        <li key={f.email}>
                          <span className="font-medium">{f.email}</span>: {f.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLastResult(null)}
                aria-label="Melding sluiten"
                className="rounded p-1 opacity-60 transition-opacity hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ── Tab 1: Opstellen ── */}
        {tab === 'compose' ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_440px] 2xl:grid-cols-[minmax(0,1fr)_480px]">
            {/* Linkerkolom: Ontvangers + Bericht */}
            <div className="min-w-0 space-y-5">
              {/* Ontvangers */}
              <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-[#041c3a]">Ontvangers</h2>
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    {regsLoading ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-400">
                        <Loader2 className="h-3 w-3 animate-spin" /> Laden…
                      </span>
                    ) : (
                      <>
                        <span className="font-semibold text-[#041c3a]">{selected.length}</span>{' '}
                        geselecteerd
                      </>
                    )}
                  </span>
                </header>

                <div className="space-y-4 p-5">
                  <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
                    <div className="space-y-1.5">
                      <Label htmlFor="mail-year" className="text-xs text-slate-600">
                        Academiejaar
                      </Label>
                      <Select
                        value={activeYearId}
                        onValueChange={(val) => {
                          setYearId(val);
                          handleSelectEvent('');
                        }}
                      >
                        <SelectTrigger id="mail-year" className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9">
                          <SelectValue placeholder="Kies jaar" />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          {years.map((y) => (
                            <SelectItem key={y.id} value={y.id}>
                              {y.naam}
                              {y.is_huidig ? ' (huidig)' : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="mail-event" className="text-xs text-slate-600">
                        Event
                      </Label>
                      <Select
                        value={eventId}
                        onValueChange={handleSelectEvent}
                        disabled={eventsLoading || events.length === 0}
                      >
                        <SelectTrigger id="mail-event" className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9">
                          <SelectValue
                            placeholder={
                              eventsLoading ? 'Events laden…' : 'Geen events in dit academiejaar'
                            }
                          />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          {events.map((e) => (
                            <SelectItem key={e.id} value={e.id}>
                              <span className="truncate">{e.titel}</span>
                              {e.event_datum && (
                                <span className="ml-1.5 text-xs text-slate-400">
                                  · {format(new Date(e.event_datum), 'd MMM yyyy', { locale: nl })}
                                </span>
                              )}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Doelgroep segmented control */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-600">Doelgroep</Label>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100/90 p-1">
                      <AudienceSegment
                        active={audience === 'confirmed'}
                        label="Ingeschrevenen"
                        count={confirmedAll.length}
                        dotClass="bg-[#041c3a]"
                        onClick={() => {
                          setAudience('confirmed');
                          setExcluded(new Set());
                          setSources([]);
                        }}
                      />
                      <AudienceSegment
                        active={audience === 'waitlist'}
                        label="Wachtlijst"
                        count={waitlistAll.length}
                        dotClass="bg-[#ed6425]"
                        onClick={() => {
                          setAudience('waitlist');
                          setExcluded(new Set());
                          setSources([]);
                        }}
                      />
                    </div>
                  </div>

                  {/* Bronfilter (enkel als meerdere bronnen aanwezig zijn) */}
                  {availableSources.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="mr-1 text-xs font-medium text-slate-500">Bron:</span>
                      <FilterPill active={sources.length === 0} onClick={() => setSources([])}>
                        Alle
                      </FilterPill>
                      {availableSources.map((src) => (
                        <FilterPill
                          key={src}
                          active={sources.includes(src)}
                          onClick={() => toggleSource(src)}
                        >
                          {SOURCE_LABELS[src] ?? src}
                        </FilterPill>
                      ))}
                    </div>
                  )}

                  {regsError && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>
                        Inschrijvingen laden mislukt: {regsError}. Controleer of de ticketing-migratie uitgevoerd is.
                      </span>
                    </div>
                  )}

                  {/* Uitklapbare ontvangerslijst */}
                  <div className="overflow-hidden rounded-lg border border-slate-200/90">
                    <button
                      type="button"
                      onClick={() => setShowList((v) => !v)}
                      className="flex w-full items-center justify-between bg-slate-50/60 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-slate-50"
                    >
                      <span className="text-slate-600 tabular-nums">
                        <span className="font-semibold text-[#041c3a]">{selected.length}</span> van{' '}
                        {recipients.length} unieke ontvanger{recipients.length === 1 ? '' : 's'}
                        {excluded.size > 0 && (
                          <span className="ml-1.5 text-slate-400">({excluded.size} uitgesloten)</span>
                        )}
                      </span>
                      <span className="flex items-center gap-1 font-medium text-slate-500">
                        {showList ? 'Sluiten' : 'Selectie aanpassen'}
                        {showList ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>

                    {showList && (
                      <div className="border-t border-slate-200/80 bg-white">
                        {recipients.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2">
                            <div className="relative min-w-[160px] flex-1">
                              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                value={recipientQuery}
                                onChange={(e) => setRecipientQuery(e.target.value)}
                                placeholder="Zoek op naam of e-mail…"
                                className="h-7 w-full rounded-md border border-slate-200 bg-slate-50/50 pl-8 pr-2.5 text-xs text-[#041c3a] placeholder:text-slate-400 focus:border-[#041c3a]/40 focus:bg-white focus:outline-none"
                              />
                            </div>
                            <div className="flex items-center gap-2 text-[11px] font-medium">
                              <button
                                type="button"
                                onClick={selectAllFiltered}
                                className="text-[#041c3a] hover:underline"
                              >
                                Alles
                              </button>
                              <span className="text-slate-300">·</span>
                              <button
                                type="button"
                                onClick={deselectAllFiltered}
                                className="text-slate-500 hover:text-[#041c3a] hover:underline"
                              >
                                Geen
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="max-h-60 overflow-y-auto">
                          {filteredRecipients.length === 0 ? (
                            <p className="px-4 py-6 text-center text-xs text-slate-400">
                              {recipients.length === 0
                                ? 'Geen ontvangers in deze selectie.'
                                : 'Geen resultaten voor deze zoekopdracht.'}
                            </p>
                          ) : (
                            <ul className="divide-y divide-slate-100">
                              {filteredRecipients.map((r) => (
                                <li key={r.id}>
                                  <label className="flex cursor-pointer items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                                    <input
                                      type="checkbox"
                                      checked={!excluded.has(r.id)}
                                      onChange={() => toggleRecipient(r.id)}
                                      className="h-3.5 w-3.5 rounded border-slate-300 accent-[#041c3a]"
                                    />
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-xs font-medium text-[#041c3a]">
                                        {fullName(r)}
                                      </span>
                                      <span className="block truncate text-[11px] text-slate-400">
                                        {r.email}
                                      </span>
                                    </span>
                                    <span className="shrink-0 rounded border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                      {SOURCE_LABELS[r.bron] ?? r.bron}
                                    </span>
                                  </label>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Bericht */}
              <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-[#041c3a]">Bericht</h2>
                  <div className="flex items-center gap-1.5">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1.5 border-slate-200 px-2.5 text-xs font-medium text-[#041c3a]"
                        >
                          <FileText className="h-3.5 w-3.5 text-slate-400" />
                          Sjablonen
                          <ChevronDown className="h-3 w-3 text-slate-400" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-72 border-slate-200 p-1">
                        <DropdownMenuLabel className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Kies een sjabloon
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {TEMPLATES.map((t) => (
                          <DropdownMenuItem
                            key={t.name}
                            onSelect={() => requestApplyTemplate(t)}
                            className="flex cursor-pointer flex-col items-start gap-0.5 rounded-md px-2 py-1.5"
                          >
                            <span className="text-xs font-medium text-[#041c3a]">{t.name}</span>
                            <span className="text-[11px] text-slate-400">{t.description}</span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    {hasDraft && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={requestClearDraft}
                        className="h-7 px-2 text-xs text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Concept leegmaken"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Wissen</span>
                      </Button>
                    )}
                  </div>
                </header>

                <div className="space-y-4 p-5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="mail-subject" className="text-xs text-slate-600">
                        Onderwerp
                      </Label>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#041c3a]"
                          >
                            <Braces className="h-3 w-3 text-[#ed6425]" />
                            Variabele
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="w-64 border-slate-200 p-1"
                          onCloseAutoFocus={(e) => e.preventDefault()}
                        >
                          <DropdownMenuLabel className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Invoegen in onderwerp
                          </DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {MAIL_VARIABLES.filter((v) => v.key !== 'ticket_link').map((v) => (
                            <DropdownMenuItem
                              key={v.key}
                              onSelect={() => insertSubjectVariable(v.key)}
                              className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5"
                            >
                              <span className="text-xs font-medium text-[#041c3a]">{v.label}</span>
                              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                {`{{${v.key}}}`}
                              </code>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <Input
                      ref={subjectInputRef}
                      id="mail-subject"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="bv. Praktische info voor {{event}}"
                      className="h-9 border-slate-200 text-sm text-[#041c3a] focus-visible:border-[#041c3a]/40 focus-visible:ring-[#041c3a]/10"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-600">Inhoud</Label>
                    <RichTextEditor
                      value={editorSeed}
                      resetKey={editorKey}
                      onChange={setHtml}
                      placeholder="Schrijf hier je bericht…"
                    />
                  </div>
                </div>
              </section>
            </div>

            {/* Rechterkolom: Live voorbeeld */}
            <aside className="xl:sticky xl:top-24 xl:self-start">
              <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-[#041c3a]">Voorbeeld</h2>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                      Voorbeelddata
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="inline-flex rounded-md border border-slate-200/80 bg-slate-50 p-0.5">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('desktop')}
                        title="Desktopweergave"
                        aria-label="Desktopweergave"
                        className={cn(
                          'rounded px-1.5 py-1 text-slate-500 transition-colors',
                          previewDevice === 'desktop'
                            ? 'bg-white text-[#041c3a] shadow-2xs'
                            : 'hover:text-[#041c3a]',
                        )}
                      >
                        <Monitor className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        title="Mobiele weergave"
                        aria-label="Mobiele weergave"
                        className={cn(
                          'rounded px-1.5 py-1 text-slate-500 transition-colors',
                          previewDevice === 'mobile'
                            ? 'bg-white text-[#041c3a] shadow-2xs'
                            : 'hover:text-[#041c3a]',
                        )}
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandedPreviewOpen(true)}
                      title="Volledig voorbeeld openen"
                      aria-label="Volledig voorbeeld openen"
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200/80 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#041c3a]"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </header>

                {/* E-mail envelop-metadata */}
                <div className="space-y-1 border-b border-slate-100 bg-slate-50/50 px-4 py-2.5 text-xs">
                  <div className="grid grid-cols-[68px_minmax(0,1fr)] gap-2">
                    <span className="text-slate-400">Van</span>
                    <span className="truncate font-medium text-slate-700">AFC Gent</span>
                  </div>
                  <div className="grid grid-cols-[68px_minmax(0,1fr)] gap-2">
                    <span className="text-slate-400">Aan</span>
                    <span className="truncate text-slate-700 tabular-nums">
                      {selected.length} {audience === 'waitlist' ? 'op de wachtlijst' : 'ingeschrevenen'}
                      {event ? ` · ${event.titel}` : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-[68px_minmax(0,1fr)] gap-2">
                    <span className="text-slate-400">Onderwerp</span>
                    <span
                      className={cn(
                        'truncate',
                        renderedSubject ? 'font-semibold text-[#041c3a]' : 'italic text-slate-400',
                      )}
                    >
                      {renderedSubject || 'Geen onderwerp'}
                    </span>
                  </div>
                </div>

                {/* E-mail canvas (exacte weergave van wrapTemplate in api/mail.ts) */}
                <div className="bg-[#f0f2f5] p-4">
                  <div
                    className={cn(
                      'mx-auto transition-[max-width] duration-200',
                      previewDevice === 'mobile' ? 'max-w-[320px]' : 'max-w-full',
                    )}
                  >
                    <EmailFrame
                      eventTitle={event?.titel ?? 'Event'}
                      bodyHtml={renderedBody}
                      maxBodyHeightClass="max-h-[420px]"
                    />
                  </div>
                </div>

                {/* Statusbalk onderaan preview */}
                <footer className="flex items-center justify-between gap-2 border-t border-slate-100 bg-white px-4 py-2.5 text-xs">
                  {missingReason ? (
                    <span className="text-slate-400">{missingReason}</span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-slate-600 tabular-nums">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Klaar voor verzending naar <strong className="font-semibold text-[#041c3a]">{selected.length}</strong>{' '}
                      ontvanger{selected.length === 1 ? '' : 's'}
                    </span>
                  )}
                </footer>
              </section>
            </aside>
          </div>
        ) : (
          /* ── Tab 2: Verzonden geschiedenis ── */
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#041c3a]">Verzonden mails</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {event ? `Overzicht voor ${event.titel}` : 'Kies een event om de verzendgeschiedenis te bekijken'}
                </p>
              </div>
              {events.length > 1 && (
                <div className="w-64">
                  <Select value={eventId} onValueChange={handleSelectEvent}>
                    <SelectTrigger className="h-8 w-full border-slate-200 bg-white text-xs">
                      <SelectValue placeholder="Kies event" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {events.map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.titel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </header>

            {history.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#041c3a]/10 bg-[#041c3a]/5">
                  <Mail className="h-5 w-5 text-[#041c3a]/50" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#041c3a]">Nog geen verzonden mails</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Zodra je een mail verstuurt voor dit event, verschijnt die hier met het verzendresultaat.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-1"
                  onClick={() => setTab('compose')}
                >
                  Nieuw bericht opstellen
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70">
                      <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400">
                        Onderwerp
                      </th>
                      <th className="px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400">
                        Doelgroep
                      </th>
                      <th className="px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400">
                        Resultaat
                      </th>
                      <th className="hidden px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400 md:table-cell">
                        Verzonden op
                      </th>
                      <th className="hidden px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400 lg:table-cell">
                        Door
                      </th>
                      <th className="px-5 py-2.5 text-right text-[10px] font-bold uppercase tracking-widest text-slate-400">
                        Acties
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((h) => (
                      <tr key={h.id} className="transition-colors hover:bg-slate-50/60">
                        <td className="max-w-xs px-5 py-3">
                          <p className="truncate text-sm font-medium text-[#041c3a]">{h.subject}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                              h.audience === 'waitlist'
                                ? 'bg-[#ed6425]/10 text-[#c9561f]'
                                : 'bg-[#041c3a]/8 text-[#041c3a]',
                            )}
                          >
                            <span
                              className={cn(
                                'h-1.5 w-1.5 rounded-full',
                                h.audience === 'waitlist' ? 'bg-[#ed6425]' : 'bg-[#041c3a]',
                              )}
                            />
                            {h.audience === 'waitlist' ? 'Wachtlijst' : 'Ingeschrevenen'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums">
                          <span className="font-medium text-emerald-700">{h.sent_count} verstuurd</span>
                          {h.failed_count > 0 && (
                            <span className="ml-1.5 text-amber-700">· {h.failed_count} mislukt</span>
                          )}
                        </td>
                        <td className="hidden px-4 py-3 text-xs text-slate-500 tabular-nums md:table-cell">
                          {format(new Date(h.created_at), 'd MMM yyyy, HH:mm', { locale: nl })}
                        </td>
                        <td className="hidden max-w-[180px] truncate px-4 py-3 text-xs text-slate-400 lg:table-cell">
                          {h.sent_by_email ?? '—'}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1 px-2 text-xs text-slate-600 hover:text-[#041c3a]"
                              onClick={() => setInspectEntry(h)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Bekijken
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1 px-2 text-xs text-[#ed6425] hover:bg-[#ed6425]/10 hover:text-[#d5571f]"
                              onClick={() => requestReuseHistory(h)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Hergebruik
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      {/* ── Bevestigingsdialog: verzenden ── */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="max-w-md border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#041c3a]">Mail verzenden?</AlertDialogTitle>
            <AlertDialogDescription>
              Controleer de gegevens hieronder voordat je verzendt. Deze actie kan niet ongedaan gemaakt worden.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Event</span>
              <span className="truncate font-medium text-[#041c3a]">{event?.titel}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Doelgroep</span>
              <span className="font-medium text-[#041c3a]">{audienceLabel}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Ontvangers</span>
              <span className="font-semibold text-[#041c3a] tabular-nums">
                {selected.length} ontvanger{selected.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-t border-slate-200/70 pt-2">
              <span className="shrink-0 text-slate-500">Onderwerp</span>
              <span className="truncate font-medium text-[#041c3a]">{subject.trim()}</span>
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleSend}
              className="bg-[#ed6425] text-white hover:bg-[#d5571f]"
            >
              Verstuur naar {selected.length}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Bevestigingsdialog: concept overschrijven / wissen ── */}
      <AlertDialog open={Boolean(pendingOverwrite)} onOpenChange={(open) => !open && setPendingOverwrite(null)}>
        <AlertDialogContent className="max-w-md border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#041c3a]">{pendingOverwrite?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pendingOverwrite?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const fn = pendingOverwrite?.onConfirm;
                setPendingOverwrite(null);
                fn?.();
              }}
              className={
                pendingOverwrite?.destructive
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#041c3a] text-white hover:bg-[#041c3a]/90'
              }
            >
              {pendingOverwrite?.confirmLabel ?? 'Doorgaan'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Volledig voorbeeld modal (live) ── */}
      <Dialog open={expandedPreviewOpen} onOpenChange={setExpandedPreviewOpen}>
        <DialogContent className="max-w-2xl border-slate-200 p-0 overflow-hidden">
          <DialogHeader className="border-b border-slate-100 px-5 py-4">
            <DialogTitle className="text-sm font-semibold text-[#041c3a]">
              {renderedSubject || 'Voorbeeld e-mail'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Voorbeeldweergave met voorbeeldgegevens · {selected.length}{' '}
              {audience === 'waitlist' ? 'op de wachtlijst' : 'ingeschrevenen'}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[75vh] overflow-y-auto bg-[#f0f2f5] p-6">
            <div className="mx-auto max-w-[600px]">
              <EmailFrame eventTitle={event?.titel ?? 'Event'} bodyHtml={renderedBody} />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Historiek-item bekijken modal ── */}
      <Dialog open={Boolean(inspectEntry)} onOpenChange={(open) => !open && setInspectEntry(null)}>
        <DialogContent className="max-w-2xl border-slate-200 p-0 overflow-hidden">
          {inspectEntry && (
            <>
              <DialogHeader className="border-b border-slate-100 px-5 py-4">
                <div className="flex items-start justify-between gap-4 pr-6">
                  <div className="min-w-0">
                    <DialogTitle className="truncate text-sm font-semibold text-[#041c3a]">
                      {inspectEntry.subject}
                    </DialogTitle>
                    <DialogDescription className="mt-0.5 text-xs">
                      {format(new Date(inspectEntry.created_at), 'd MMMM yyyy, HH:mm', { locale: nl })} ·{' '}
                      {inspectEntry.audience === 'waitlist' ? 'Wachtlijst' : 'Ingeschrevenen'} ·{' '}
                      {inspectEntry.sent_count} verstuurd
                      {inspectEntry.failed_count > 0 ? `, ${inspectEntry.failed_count} mislukt` : ''}
                    </DialogDescription>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 gap-1.5 text-xs text-[#041c3a]"
                    onClick={() => requestReuseHistory(inspectEntry)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Hergebruik
                  </Button>
                </div>
              </DialogHeader>
              <div className="max-h-[70vh] overflow-y-auto bg-[#f0f2f5] p-6">
                <div className="mx-auto max-w-[600px]">
                  <EmailFrame
                    eventTitle={event?.titel ?? 'Event'}
                    bodyHtml={previewHtml(inspectEntry.html, event)}
                  />
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}

// ─── Subcomponents ────────────────────────────────────────────────────────────

function EmailFrame({
  eventTitle,
  bodyHtml,
  maxBodyHeightClass,
}: {
  eventTitle: string;
  bodyHtml: string;
  maxBodyHeightClass?: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200/90 bg-white shadow-2xs">
      <div className="h-1 bg-[#ed6425]" />
      <div className="px-6 pt-5">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#ed6425]">AFC Gent</p>
      </div>
      <div className={cn('px-6 py-4', maxBodyHeightClass && `${maxBodyHeightClass} overflow-y-auto`)}>
        {bodyHtml ? (
          <div className="mail-preview" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
        ) : (
          <p className="py-6 text-center text-xs text-slate-400">
            Typ een bericht om het voorbeeld te bekijken.
          </p>
        )}
      </div>
      <div className="bg-[#041c3a] px-6 py-3.5 text-[11px] text-slate-300">
        {eventTitle} · Academics for Companies Gent
      </div>
    </div>
  );
}

function AudienceSegment({
  active,
  label,
  count,
  dotClass,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  dotClass: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center justify-between rounded-md px-3 py-2 text-xs transition-all',
        active
          ? 'bg-white font-semibold text-[#041c3a] shadow-2xs ring-1 ring-slate-200/70'
          : 'font-medium text-slate-500 hover:text-[#041c3a]',
      )}
    >
      <span className="flex items-center gap-2">
        <span className={cn('h-1.5 w-1.5 rounded-full', active ? dotClass : 'bg-slate-300')} />
        {label}
      </span>
      <span
        className={cn(
          'rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
          active ? 'bg-slate-100 text-[#041c3a]' : 'text-slate-400',
        )}
      >
        {count}
      </span>
    </button>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
        active
          ? 'border-[#041c3a] bg-[#041c3a] text-white'
          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-[#041c3a]',
      )}
    >
      {children}
    </button>
  );
}
