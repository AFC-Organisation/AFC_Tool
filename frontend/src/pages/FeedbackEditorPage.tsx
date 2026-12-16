import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  ChevronDown,
  Copy,
  CopyPlus,
  ExternalLink,
  Loader2,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { FeedbackFieldInput } from '@/components/feedback/FeedbackFieldInput';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { slugify } from '@/lib/ticketing';
import { brusselsLocalToIso, formatDateTime, isoToBrusselsInput } from '@/lib/datetime';
import {
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  copyFeedbackLink,
  createField,
  defaultClosesAt,
  defaultEventFields,
  feedbackPublicPath,
  newFieldId,
  validateForm,
} from '@/lib/feedback';
import { fetchFeedbackForm, isSlugAvailable, saveFeedbackForm } from '@/hooks/useFeedbackForms';
import type { FeedbackAnswer, FeedbackField, FeedbackFieldType } from '@/types/feedback';

type EventOption = { id: string; titel: string; event_datum: string | null; type: string };
type PreviewDevice = 'desktop' | 'mobile';

const NO_EVENT = '__none__';
const inputClass =
  'border-slate-200 text-sm text-[#041c3a] focus-visible:border-[#041c3a]/40 focus-visible:ring-[#041c3a]/10';

export default function FeedbackEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialEventParam = searchParams.get('event') ?? '';

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [events, setEvents] = useState<EventOption[]>([]);

  const [titel, setTitel] = useState('');
  const [beschrijving, setBeschrijving] = useState('');
  const [eventId, setEventId] = useState<string>(initialEventParam);
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [closesAt, setClosesAt] = useState(() => isoToBrusselsInput(defaultClosesAt().toISOString()));
  const [isActive, setIsActive] = useState(true);
  const [bedanktTekst, setBedanktTekst] = useState('');
  const [fields, setFields] = useState<FeedbackField[]>(() => (isNew ? defaultEventFields() : []));
  const [savedSlug, setSavedSlug] = useState<string | null>(null);
  const [preview, setPreview] = useState<Record<string, FeedbackAnswer>>({});
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [resetDefaultsOpen, setResetDefaultsOpen] = useState(false);
  const [now] = useState(() => Date.now());

  // Events voor de koppeling (alle niet-verwijderde, recentste eerst)
  useEffect(() => {
    let cancelled = false;
    supabase
      .from('events')
      .select('id, titel, event_datum, type')
      .is('deleted_at', null)
      .order('event_datum', { ascending: false, nullsFirst: false })
      .then(({ data }) => {
        if (cancelled) return;
        const list = (data as EventOption[]) ?? [];
        setEvents(list);
        // Nieuw formulier vanuit een event (?event=…): titel + sluitingsdatum voorinvullen
        if (isNew && initialEventParam) {
          const ev = list.find((e) => e.id === initialEventParam);
          if (ev) {
            setTitel((prev) => prev || `Feedback: ${ev.titel}`);
            setSlug((prev) => prev || slugify(`Feedback: ${ev.titel}`));
            setClosesAt(isoToBrusselsInput(defaultClosesAt(ev.event_datum).toISOString()));
          }
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isNew, initialEventParam]);

  // Bestaand formulier laden
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    fetchFeedbackForm(id)
      .then((form) => {
        if (cancelled) return;
        if (!form) {
          toast.error('Formulier niet gevonden');
          navigate('/feedback', { replace: true });
          return;
        }
        setTitel(form.titel);
        setBeschrijving(form.beschrijving ?? '');
        setEventId(form.event_id ?? '');
        setSlug(form.slug);
        setSlugTouched(true);
        setClosesAt(isoToBrusselsInput(form.closes_at));
        setIsActive(form.is_active);
        setBedanktTekst(form.bedankt_tekst ?? '');
        setFields(form.fields);
        setSavedSlug(form.slug);
      })
      .catch((err: unknown) => toast.error(err instanceof Error ? err.message : 'Laden mislukt'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id, navigate]);

  // Slug volgt de titel tot iemand hem zelf aanpast
  function changeTitel(value: string) {
    setTitel(value);
    if (!slugTouched) setSlug(slugify(value));
  }

  const closesIso = useMemo(() => {
    try {
      return brusselsLocalToIso(closesAt);
    } catch {
      return null;
    }
  }, [closesAt]);
  const closesInPast = closesIso ? new Date(closesIso).getTime() <= now : false;

  const liveStatus = !isActive ? 'concept' : closesInPast ? 'gesloten' : 'open';

  function updateField(fid: string, patch: Partial<FeedbackField>) {
    setFields((prev) => prev.map((f) => (f.id === fid ? { ...f, ...patch } : f)));
  }
  function moveField(index: number, dir: -1 | 1) {
    setFields((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }
  function duplicateField(index: number) {
    setFields((prev) => {
      const copy = {
        ...prev[index],
        id: newFieldId(),
        options: prev[index].options ? [...prev[index].options!] : undefined,
      };
      return [...prev.slice(0, index + 1), copy, ...prev.slice(index + 1)];
    });
  }
  function addField(type: FeedbackFieldType) {
    setFields((prev) => [...prev, createField(type)]);
    setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 50);
  }

  function setClosesFromNow(days: number) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(23, 59, 0, 0);
    setClosesAt(isoToBrusselsInput(d.toISOString()));
  }

  function handleRequestDefaults() {
    if (fields.length === 0) {
      setFields(defaultEventFields());
      return;
    }
    setResetDefaultsOpen(true);
  }

  async function handleSave() {
    const problem = validateForm({ titel, slug, closes_at: closesIso, fields });
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      if (!(await isSlugAvailable(slug, id ?? null))) {
        toast.error('Deze link is al in gebruik. Kies een andere.');
        return;
      }
      const saved = await saveFeedbackForm(id ?? null, {
        titel: titel.trim(),
        beschrijving: beschrijving.trim() || null,
        event_id: eventId || null,
        slug,
        closes_at: closesIso!,
        is_active: isActive,
        bedankt_tekst: bedanktTekst.trim() || null,
        fields,
      });
      setSavedSlug(saved.slug);
      toast.success(isNew ? 'Formulier aangemaakt' : 'Wijzigingen opgeslagen', {
        description:
          isActive && !closesInPast ? 'Het formulier is nu bereikbaar via de link.' : undefined,
      });
      if (isNew) navigate(`/feedback/${saved.id}`, { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Opslaan mislukt');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <AppLayout title="Feedbackformulier" subtitle="Laden…">
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-[#ed6425]" /> Formulier laden…
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout
      title={isNew ? 'Nieuw feedbackformulier' : 'Formulier bewerken'}
      subtitle={titel || 'Stel je vragen samen en deel de publieke link'}
      actions={
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="h-8 border-slate-200 text-slate-600 hover:text-[#041c3a]"
            onClick={() => navigate('/feedback')}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Terug
          </Button>
          {!isNew && id && (
            <Button
              variant="outline"
              className="h-8 border-slate-200 text-[#041c3a]"
              onClick={() => navigate(`/feedback/${id}/antwoorden`)}
            >
              <BarChart3 className="h-3.5 w-3.5 text-slate-400" /> Antwoorden
            </Button>
          )}
          {savedSlug && (
            <Button
              variant="outline"
              className="h-8 border-slate-200 text-[#041c3a]"
              onClick={() => copyFeedbackLink(savedSlug)}
            >
              <Copy className="h-3.5 w-3.5 text-slate-400" /> Kopieer link
            </Button>
          )}
          <Button
            className="h-8 bg-[#ed6425] text-white hover:bg-[#d5571f]"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Opslaan
          </Button>
        </div>
      }
    >
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_440px] 2xl:grid-cols-[minmax(0,1fr)_480px]">
        <div className="min-w-0 space-y-5">
          {/* ── Instellingen ── */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#041c3a]">Instellingen</h2>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                  liveStatus === 'open'
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                    : liveStatus === 'concept'
                      ? 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80'
                      : 'bg-[#041c3a]/6 text-[#041c3a] ring-1 ring-[#041c3a]/10',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    liveStatus === 'open'
                      ? 'bg-emerald-500'
                      : liveStatus === 'concept'
                        ? 'bg-slate-400'
                        : 'bg-[#041c3a]/60',
                  )}
                />
                {liveStatus === 'open' ? 'Open' : liveStatus === 'concept' ? 'Concept' : 'Gesloten'}
              </span>
            </header>

            <div className="space-y-4 p-5">
              <div className="space-y-1.5">
                <Label htmlFor="fb-titel" className="text-xs text-slate-600">
                  Titel
                </Label>
                <Input
                  id="fb-titel"
                  value={titel}
                  onChange={(e) => changeTitel(e.target.value)}
                  placeholder="bv. Feedback AFC Netwerkavond"
                  className={cn(inputClass, 'h-9')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fb-beschrijving" className="text-xs text-slate-600">
                  Intro <span className="font-normal text-slate-400">(optioneel)</span>
                </Label>
                <Textarea
                  id="fb-beschrijving"
                  value={beschrijving}
                  onChange={(e) => setBeschrijving(e.target.value)}
                  rows={2}
                  placeholder="Bedankt om erbij te zijn! Het invullen duurt maar 1 minuut."
                  className={inputClass}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="fb-event" className="text-xs text-slate-600">
                    Gekoppeld event <span className="font-normal text-slate-400">(optioneel)</span>
                  </Label>
                  <Select
                    value={eventId || NO_EVENT}
                    onValueChange={(v) => setEventId(v === NO_EVENT ? '' : v)}
                  >
                    <SelectTrigger
                      id="fb-event"
                      className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9"
                    >
                      <SelectValue placeholder="Geen event gekoppeld" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value={NO_EVENT}>Geen event gekoppeld</SelectItem>
                      {events.map((ev) => (
                        <SelectItem key={ev.id} value={ev.id}>
                          <span className="truncate">{ev.titel}</span>
                          {ev.event_datum && (
                            <span className="ml-1.5 text-xs text-slate-400">
                              · {new Date(ev.event_datum).toLocaleDateString('nl-BE')}
                            </span>
                          )}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="fb-slug" className="text-xs text-slate-600">
                    Publieke link
                  </Label>
                  <div className="flex h-9 items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-sm transition-shadow focus-within:border-[#041c3a]/40 focus-within:ring-2 focus-within:ring-[#041c3a]/10">
                    <span className="shrink-0 border-r border-slate-200 px-2.5 font-mono text-xs text-slate-400">
                      /f/
                    </span>
                    <input
                      id="fb-slug"
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(slugify(e.target.value));
                      }}
                      className="h-full w-full bg-white px-2.5 font-mono text-xs text-[#041c3a] outline-none placeholder:text-slate-400"
                      placeholder="netwerkavond-2026"
                    />
                  </div>
                </div>
              </div>

              {/* Zichtbaarheid & sluitingsdatum */}
              <div className="space-y-3.5 rounded-lg border border-slate-200/80 bg-slate-50/50 p-4">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div className="space-y-1.5">
                    <Label htmlFor="fb-closes" className="text-xs text-slate-600">
                      Sluitingsdatum
                    </Label>
                    <Input
                      id="fb-closes"
                      type="datetime-local"
                      value={closesAt}
                      onChange={(e) => setClosesAt(e.target.value)}
                      className={cn(inputClass, 'h-9 bg-white')}
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: '+1 week', days: 7 },
                      { label: '+2 weken', days: 14 },
                      { label: '+1 maand', days: 30 },
                    ].map((q) => (
                      <button
                        key={q.days}
                        type="button"
                        onClick={() => setClosesFromNow(q.days)}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-[#041c3a]"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className={cn('text-xs', closesInPast ? 'font-medium text-red-600' : 'text-slate-500')}>
                  {closesInPast
                    ? 'Deze datum ligt in het verleden: het formulier is gesloten en niet beschikbaar in de QR Generator.'
                    : 'Na deze datum wordt indienen automatisch gesloten en verdwijnt het formulier uit de QR Generator.'}
                </p>

                <div className="border-t border-slate-200/70 pt-3">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <div>
                      <span className="block text-xs font-semibold text-[#041c3a]">Gepubliceerd</span>
                      <span className="block text-xs text-slate-400">
                        {isActive
                          ? 'Iedereen met de link kan dit formulier invullen.'
                          : 'Concept: het formulier is nog niet publiek toegankelijk.'}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-[#041c3a]"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fb-bedankt" className="text-xs text-slate-600">
                  Bedankbericht na indienen <span className="font-normal text-slate-400">(optioneel)</span>
                </Label>
                <Textarea
                  id="fb-bedankt"
                  value={bedanktTekst}
                  onChange={(e) => setBedanktTekst(e.target.value)}
                  rows={2}
                  placeholder="Bedankt voor je feedback! Tot op een volgend AFC-event."
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          {/* ── Vragen ── */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#041c3a]">Vragen</h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                  {fields.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRequestDefaults}
                  className="h-7 gap-1.5 px-2.5 text-xs text-slate-500 hover:text-[#041c3a]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Standaardvragen
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 border-slate-200 px-2.5 text-xs font-medium text-[#041c3a]"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#ed6425]" />
                      Vraag toevoegen
                      <ChevronDown className="h-3 w-3 text-slate-400" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 border-slate-200 p-1">
                    <DropdownMenuLabel className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Kies vraagtype
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {FIELD_TYPES.map((t) => (
                      <DropdownMenuItem
                        key={t.type}
                        onSelect={() => addField(t.type)}
                        className="flex cursor-pointer flex-col items-start gap-0.5 rounded-md px-2 py-1.5"
                      >
                        <span className="text-xs font-medium text-[#041c3a]">{t.label}</span>
                        <span className="text-[11px] text-slate-400">{t.description}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </header>

            <div className="space-y-3 p-5">
              {fields.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
                  <p className="text-xs font-medium text-slate-500">Nog geen vragen toegevoegd.</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Kies een vraagtype hieronder of laad de standaardvragen.
                  </p>
                </div>
              ) : (
                fields.map((field, index) => (
                  <FieldEditor
                    key={field.id}
                    field={field}
                    index={index}
                    total={fields.length}
                    onChange={(patch) => updateField(field.id, patch)}
                    onMove={(dir) => moveField(index, dir)}
                    onDuplicate={() => duplicateField(index)}
                    onRemove={() => setFields((prev) => prev.filter((f) => f.id !== field.id))}
                  />
                ))
              )}

              {/* Compacte snelkoppeling onderaan de lijst */}
              <div className="pt-2">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Snel vraag toevoegen
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {FIELD_TYPES.map((t) => (
                    <button
                      key={t.type}
                      type="button"
                      onClick={() => addField(t.type)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-[#041c3a]/40 hover:text-[#041c3a]"
                    >
                      <Plus className="h-3 w-3 text-[#ed6425]" />
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* ── Live preview ── */}
        <aside className="xl:sticky xl:top-24 xl:self-start">
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#041c3a]">Voorbeeld</h2>
                {savedSlug && (
                  <a
                    href={feedbackPublicPath(savedSlug)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#ed6425] hover:underline"
                  >
                    Publieke pagina
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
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
            </header>

            <div className="max-h-[calc(100vh-14.5rem)] overflow-y-auto bg-[#f0f2f5] p-4">
              <div
                className={cn(
                  'mx-auto transition-[max-width] duration-200',
                  previewDevice === 'mobile' ? 'max-w-[320px]' : 'max-w-full',
                )}
              >
                <div className="mb-3.5">
                  {eventId && (
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#ed6425]">
                      {events.find((e) => e.id === eventId)?.titel}
                    </p>
                  )}
                  <p className="mt-1 text-lg font-bold text-[#041c3a]">
                    {titel || 'Titel van je formulier'}
                  </p>
                  {beschrijving && (
                    <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-500">
                      {beschrijving}
                    </p>
                  )}
                  {closesIso && (
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      Open tot {formatDateTime(closesIso)}
                    </p>
                  )}
                </div>

                <div className="space-y-5 rounded-xl border border-[#d8dee8] bg-white p-5 shadow-2xs">
                  {fields.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">
                      Je vragen verschijnen hier zodra je ze toevoegt.
                    </p>
                  ) : (
                    fields.map((f) => (
                      <FeedbackFieldInput
                        key={f.id}
                        field={{ ...f, options: (f.options ?? []).filter((o) => o.trim()) }}
                        value={preview[f.id]}
                        onChange={(v) =>
                          setPreview((p) => {
                            const n = { ...p };
                            if (v === undefined) delete n[f.id];
                            else n[f.id] = v;
                            return n;
                          })
                        }
                      />
                    ))
                  )}
                  <div className="rounded-lg bg-[#041c3a] py-2.5 text-center text-xs font-semibold text-white">
                    Feedback versturen
                  </div>
                </div>
              </div>
            </div>

            <footer className="border-t border-slate-100 bg-white px-4 py-2.5 text-[11px] text-slate-400">
              Interactief voorbeeld — ingevulde testantwoorden worden niet opgeslagen.
            </footer>
          </section>
        </aside>
      </div>

      {/* Bevestigingsdialog standaardvragen */}
      <AlertDialog open={resetDefaultsOpen} onOpenChange={setResetDefaultsOpen}>
        <AlertDialogContent className="max-w-md border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#041c3a]">Standaardvragen laden?</AlertDialogTitle>
            <AlertDialogDescription>
              De huidige {fields.length} {fields.length === 1 ? 'vraag wordt' : 'vragen worden'}{' '}
              vervangen door het standaard feedbackformulier voor events.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => setFields(defaultEventFields())}
              className="bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
            >
              Vervangen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}

// ─── Eén vraag bewerken ───────────────────────────────────────────────────────

function FieldEditor({
  field,
  index,
  total,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: {
  field: FeedbackField;
  index: number;
  total: number;
  onChange: (patch: Partial<FeedbackField>) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const hasOptions = field.type === 'choice' || field.type === 'checkboxes';

  return (
    <div className="rounded-lg border border-slate-200/90 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-3.5 py-2">
        <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
          {String(index + 1).padStart(2, '0')}
        </span>

        <Select
          value={field.type}
          onValueChange={(value) => {
            const type = value as FeedbackFieldType;
            const fresh = createField(type);
            onChange({
              type,
              max: fresh.max,
              min: fresh.min,
              minLabel: fresh.minLabel,
              maxLabel: fresh.maxLabel,
              options: fresh.options && (field.options?.length ? field.options : fresh.options),
            });
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label="Type vraag"
            className="h-7 w-40 border-slate-200 bg-white text-xs font-medium text-[#041c3a]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {FIELD_TYPES.map((t) => (
              <SelectItem key={t.type} value={t.type}>
                {FIELD_TYPE_LABELS[t.type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={field.required}
            onChange={(e) => onChange({ required: e.target.checked })}
            className="h-3.5 w-3.5 rounded border-slate-300 accent-[#041c3a]"
          />
          Verplicht
        </label>

        <div className="ml-auto flex items-center gap-0.5">
          <IconBtn label="Omhoog" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp />
          </IconBtn>
          <IconBtn label="Omlaag" disabled={index === total - 1} onClick={() => onMove(1)}>
            <ArrowDown />
          </IconBtn>
          <IconBtn label="Dupliceren" onClick={onDuplicate}>
            <CopyPlus />
          </IconBtn>
          <IconBtn label="Verwijderen" onClick={onRemove} danger>
            <Trash2 />
          </IconBtn>
        </div>
      </div>

      <div className="space-y-2.5 p-3.5">
        <Input
          value={field.label}
          onChange={(e) => onChange({ label: e.target.value })}
          placeholder="Vraagtekst"
          className={cn(inputClass, 'h-9 font-medium')}
        />
        <Input
          value={field.help ?? ''}
          onChange={(e) => onChange({ help: e.target.value })}
          placeholder="Extra toelichting (optioneel)"
          className={cn(inputClass, 'h-8 text-xs')}
        />

        {field.type === 'stars' && (
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Label className="text-xs text-slate-500">Aantal sterren</Label>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {[3, 4, 5, 6, 7, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChange({ max: n })}
                  className={cn(
                    'h-7 min-w-8 rounded-md px-2 text-xs font-semibold transition-colors tabular-nums',
                    (field.max ?? 5) === n
                      ? 'bg-[#041c3a] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-[#041c3a]',
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}

        {field.type === 'scale' && (
          <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
            <div className="flex items-center gap-2">
              <Label className="shrink-0 text-xs text-slate-500">Van</Label>
              <Select
                value={String(field.min ?? 0)}
                onValueChange={(v) => onChange({ min: Number(v) })}
              >
                <SelectTrigger className="w-16 border-slate-200 bg-white text-xs data-[size=default]:h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="0">0</SelectItem>
                  <SelectItem value="1">1</SelectItem>
                </SelectContent>
              </Select>
              <Label className="shrink-0 text-xs text-slate-500">tot</Label>
              <Input
                type="number"
                min={(field.min ?? 0) + 1}
                max={100}
                value={field.max ?? 10}
                onChange={(e) => onChange({ max: Number(e.target.value) })}
                className={cn(inputClass, 'h-8 w-20 text-xs tabular-nums')}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 sm:justify-end">
              {[5, 10, 20, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChange({ max: n })}
                  className={cn(
                    'rounded-md border px-2 py-1 text-xs font-medium transition-colors tabular-nums',
                    (field.max ?? 10) === n
                      ? 'border-[#041c3a] bg-[#041c3a] text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                  )}
                >
                  op {n}
                </button>
              ))}
            </div>

            <Input
              value={field.minLabel ?? ''}
              onChange={(e) => onChange({ minLabel: e.target.value })}
              placeholder="Label laagste score (bv. Slecht)"
              className={cn(inputClass, 'h-8 text-xs')}
            />
            <Input
              value={field.maxLabel ?? ''}
              onChange={(e) => onChange({ maxLabel: e.target.value })}
              placeholder="Label hoogste score (bv. Uitstekend)"
              className={cn(inputClass, 'h-8 text-xs')}
            />
          </div>
        )}

        {hasOptions && (
          <div className="space-y-1.5 pt-1">
            {(field.options ?? []).map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <span
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 border border-slate-300',
                    field.type === 'choice' ? 'rounded-full' : 'rounded-sm',
                  )}
                />
                <Input
                  value={opt}
                  onChange={(e) => {
                    const next = [...(field.options ?? [])];
                    next[i] = e.target.value;
                    onChange({ options: next });
                  }}
                  placeholder={`Optie ${i + 1}`}
                  className={cn(inputClass, 'h-8 text-xs')}
                />
                <IconBtn
                  label="Optie verwijderen"
                  onClick={() => onChange({ options: (field.options ?? []).filter((_, j) => j !== i) })}
                >
                  <Trash2 />
                </IconBtn>
              </div>
            ))}
            <button
              type="button"
              onClick={() => onChange({ options: [...(field.options ?? []), ''] })}
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#ed6425] hover:underline"
            >
              <Plus className="h-3 w-3" /> Optie toevoegen
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function IconBtn({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors [&_svg]:h-3.5 [&_svg]:w-3.5',
        'hover:bg-slate-200/60 hover:text-[#041c3a] disabled:pointer-events-none disabled:opacity-30',
        danger && 'hover:bg-red-50 hover:text-red-600',
      )}
    >
      {children}
    </button>
  );
}
