import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarClock,
  Copy,
  CopyPlus,
  Eye,
  Loader2,
  Plus,
  Save,
  Settings2,
  Trash2,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { FeedbackFieldInput } from '@/components/feedback/FeedbackFieldInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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

const inputClass = 'border-slate-200 focus-visible:ring-[#ed6425]/30';

export default function FeedbackEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [events, setEvents] = useState<EventOption[]>([]);

  const [titel, setTitel] = useState('');
  const [beschrijving, setBeschrijving] = useState('');
  const [eventId, setEventId] = useState<string>(searchParams.get('event') ?? '');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [closesAt, setClosesAt] = useState(() => isoToBrusselsInput(defaultClosesAt().toISOString()));
  const [isActive, setIsActive] = useState(true);
  const [bedanktTekst, setBedanktTekst] = useState('');
  const [fields, setFields] = useState<FeedbackField[]>(() => (isNew ? defaultEventFields() : []));
  const [savedSlug, setSavedSlug] = useState<string | null>(null);
  const [preview, setPreview] = useState<Record<string, FeedbackAnswer>>({});
  const [now] = useState(() => Date.now());

  // Events voor de koppeling (alle niet-verwijderde, recentste eerst)
  useEffect(() => {
    supabase
      .from('events')
      .select('id, titel, event_datum, type')
      .is('deleted_at', null)
      .order('event_datum', { ascending: false, nullsFirst: false })
      .then(({ data }) => setEvents((data as EventOption[]) ?? []));
  }, []);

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

  // Nieuw formulier vanuit een event (?event=…): titel + sluitingsdatum voorinvullen
  useEffect(() => {
    if (!isNew || !eventId || titel) return;
    const ev = events.find((e) => e.id === eventId);
    if (!ev) return;
    changeTitel(`Feedback: ${ev.titel}`);
    setClosesAt(isoToBrusselsInput(defaultClosesAt(ev.event_datum).toISOString()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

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
      const copy = { ...prev[index], id: newFieldId(), options: prev[index].options ? [...prev[index].options!] : undefined };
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
        description: isActive && !closesInPast ? 'Het formulier is nu bereikbaar via de link.' : undefined,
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
        <div className="flex items-center gap-2 py-12 text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Laden…
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout
      title={isNew ? 'Nieuw feedbackformulier' : 'Feedbackformulier bewerken'}
      subtitle={titel || 'Stel je vragen samen en deel de link'}
      actions={
        <div className="flex items-center gap-2">
          <Button variant="outline" className="h-8" onClick={() => navigate('/feedback')}>
            <ArrowLeft className="h-3.5 w-3.5" /> Terug
          </Button>
          {savedSlug && (
            <Button variant="outline" className="h-8" onClick={() => copyFeedbackLink(savedSlug)}>
              <Copy className="h-3.5 w-3.5" /> Kopieer link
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
      <div className="mx-auto grid max-w-screen-2xl gap-6 xl:grid-cols-[minmax(0,1fr)_460px]">
        <div className="space-y-6">
          {/* ── Instellingen ── */}
          <Panel title="Instellingen" icon={<Settings2 className="h-4 w-4" />}>
            <div className="grid gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="fb-titel">Titel</Label>
                <Input
                  id="fb-titel"
                  value={titel}
                  onChange={(e) => changeTitel(e.target.value)}
                  placeholder="bv. Feedback AFC Netwerkavond"
                  className={inputClass}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fb-beschrijving">Intro (optioneel)</Label>
                <Textarea
                  id="fb-beschrijving"
                  value={beschrijving}
                  onChange={(e) => setBeschrijving(e.target.value)}
                  rows={2}
                  placeholder="Bedankt om erbij te zijn! Het invullen duurt maar 1 minuut."
                  className={inputClass}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="fb-event">Gekoppeld aan (optioneel)</Label>
                  <select
                    id="fb-event"
                    value={eventId}
                    onChange={(e) => setEventId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="">Geen event / workshop / project</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.titel}
                        {ev.event_datum ? ` (${new Date(ev.event_datum).toLocaleDateString('nl-BE')})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fb-slug">Link</Label>
                  <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 pl-3 text-sm focus-within:ring-2 focus-within:ring-[#ed6425]/30">
                    <span className="shrink-0 text-slate-400">/f/</span>
                    <input
                      id="fb-slug"
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(slugify(e.target.value));
                      }}
                      className="h-9 w-full rounded-r-md bg-white px-2 outline-none"
                      placeholder="netwerkavond-2026"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div className="space-y-1.5">
                    <Label htmlFor="fb-closes" className="flex items-center gap-1.5">
                      <CalendarClock className="h-3.5 w-3.5 text-[#ed6425]" /> Zichtbaar tot (sluitingsdatum)
                    </Label>
                    <Input
                      id="fb-closes"
                      type="datetime-local"
                      value={closesAt}
                      onChange={(e) => setClosesAt(e.target.value)}
                      className={cn(inputClass, 'bg-white')}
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
                        className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-[#041c3a]/40"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className={cn('mt-2 text-xs', closesInPast ? 'font-medium text-red-600' : 'text-slate-500')}>
                  {closesInPast
                    ? 'Deze datum ligt in het verleden: het formulier is gesloten, indienen kan niet meer en het verschijnt niet in de QR-generator.'
                    : 'Na deze datum kan niemand nog indienen en verdwijnt het formulier uit de QR-generator.'}
                </p>

                <label className="mt-4 flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 accent-[#ed6425]"
                  />
                  <span className="text-sm font-medium text-[#041c3a]">Gepubliceerd</span>
                  <span className="text-xs text-slate-500">
                    {isActive ? 'iedereen met de link kan invullen' : 'concept: de link werkt nog niet'}
                  </span>
                </label>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fb-bedankt">Bedankbericht na indienen (optioneel)</Label>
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
          </Panel>

          {/* ── Vragen ── */}
          <Panel
            title={`Vragen (${fields.length})`}
            icon={<Plus className="h-4 w-4" />}
            action={
              <button
                type="button"
                onClick={() => {
                  if (fields.length && !confirm('Huidige vragen vervangen door het standaardformulier?')) return;
                  setFields(defaultEventFields());
                }}
                className="flex items-center gap-1 text-xs text-slate-500 hover:text-[#ed6425]"
              >
                <Wand2 className="h-3.5 w-3.5" /> Standaardvragen laden
              </button>
            }
          >
            <div className="space-y-3">
              {fields.length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-sm text-slate-400">
                  Nog geen vragen. Voeg er hieronder een toe.
                </p>
              )}
              {fields.map((field, index) => (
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
              ))}
            </div>

            <div className="mt-5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Vraag toevoegen</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {FIELD_TYPES.map((t) => (
                  <button
                    key={t.type}
                    type="button"
                    onClick={() => addField(t.type)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left transition hover:border-[#ed6425] hover:bg-[#ed6425]/5"
                  >
                    <span className="block text-sm font-semibold text-[#041c3a]">+ {t.label}</span>
                    <span className="block text-[11px] text-slate-400">{t.description}</span>
                  </button>
                ))}
              </div>
            </div>
          </Panel>
        </div>

        {/* ── Live preview ── */}
        <div className="xl:sticky xl:top-24 xl:self-start">
          <Panel
            title="Voorbeeld"
            icon={<Eye className="h-4 w-4" />}
            action={
              savedSlug && (
                <a
                  href={feedbackPublicPath(savedSlug)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-[#ed6425] hover:underline"
                >
                  Open publieke pagina ↗
                </a>
              )
            }
          >
            <div className="max-h-[calc(100vh-14rem)] overflow-y-auto rounded-xl bg-[#f0f2f5] p-4">
              <div className="mb-4">
                {eventId && (
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#ed6425]">
                    {events.find((e) => e.id === eventId)?.titel}
                  </p>
                )}
                <p className="mt-1 text-xl font-bold text-[#041c3a]">{titel || 'Titel van je formulier'}</p>
                {beschrijving && <p className="mt-1 whitespace-pre-line text-sm text-slate-500">{beschrijving}</p>}
                {closesIso && (
                  <p className="mt-2 text-[11px] text-slate-400">Open tot {formatDateTime(closesIso)}</p>
                )}
              </div>
              <div className="space-y-6 rounded-2xl border border-[#d8dee8] bg-white p-5">
                {fields.length === 0 ? (
                  <p className="text-sm text-slate-400">Je vragen verschijnen hier.</p>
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
                <div className="rounded-full bg-[#041c3a] py-3 text-center text-sm font-semibold text-white opacity-90">
                  Feedback versturen
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>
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
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#041c3a] text-[11px] font-bold text-white">
          {index + 1}
        </span>
        <select
          value={field.type}
          onChange={(e) => {
            const type = e.target.value as FeedbackFieldType;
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
          className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-[#041c3a]"
          aria-label="Type vraag"
        >
          {FIELD_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {FIELD_TYPE_LABELS[t.type]}
            </option>
          ))}
        </select>
        <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={field.required}
            onChange={(e) => onChange({ required: e.target.checked })}
            className="h-3.5 w-3.5 accent-[#ed6425]"
          />
          Verplicht
        </label>
        <div className="ml-auto flex items-center">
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

      <div className="grid gap-3">
        <Input
          value={field.label}
          onChange={(e) => onChange({ label: e.target.value })}
          placeholder="Vraag"
          className={cn(inputClass, 'font-medium')}
        />
        <Input
          value={field.help ?? ''}
          onChange={(e) => onChange({ help: e.target.value })}
          placeholder="Extra uitleg (optioneel)"
          className={cn(inputClass, 'text-sm')}
        />

        {field.type === 'stars' && (
          <div className="flex items-center gap-3">
            <Label className="text-xs text-slate-500">Aantal sterren</Label>
            <div className="flex gap-1">
              {[3, 4, 5, 6, 7, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChange({ max: n })}
                  className={cn(
                    'h-8 w-9 rounded-md border text-sm font-semibold',
                    (field.max ?? 5) === n
                      ? 'border-[#ed6425] bg-[#ed6425] text-white'
                      : 'border-slate-200 text-slate-600 hover:border-[#ed6425]/60',
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}

        {field.type === 'scale' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-2">
              <Label className="shrink-0 text-xs text-slate-500">Score van</Label>
              <select
                value={field.min ?? 0}
                onChange={(e) => onChange({ min: Number(e.target.value) })}
                className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
              >
                <option value={0}>0</option>
                <option value={1}>1</option>
              </select>
              <Label className="shrink-0 text-xs text-slate-500">tot</Label>
              <Input
                type="number"
                min={(field.min ?? 0) + 1}
                max={100}
                value={field.max ?? 10}
                onChange={(e) => onChange({ max: Number(e.target.value) })}
                className={cn(inputClass, 'h-9 w-20')}
              />
            </div>
            <div className="flex gap-1">
              {[5, 10, 20, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChange({ max: n })}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs',
                    (field.max ?? 10) === n
                      ? 'border-[#041c3a] bg-[#041c3a] text-white'
                      : 'border-slate-200 text-slate-600',
                  )}
                >
                  op {n}
                </button>
              ))}
            </div>
            <Input
              value={field.minLabel ?? ''}
              onChange={(e) => onChange({ minLabel: e.target.value })}
              placeholder="Uitleg laagste score (bv. Slecht)"
              className={cn(inputClass, 'text-sm')}
            />
            <Input
              value={field.maxLabel ?? ''}
              onChange={(e) => onChange({ maxLabel: e.target.value })}
              placeholder="Uitleg hoogste score (bv. Uitstekend)"
              className={cn(inputClass, 'text-sm')}
            />
          </div>
        )}

        {hasOptions && (
          <div className="space-y-2">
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
                  className={cn(inputClass, 'h-9 text-sm')}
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
              className="text-xs font-medium text-[#ed6425] hover:underline"
            >
              + Optie toevoegen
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
        'flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition [&_svg]:h-3.5 [&_svg]:w-3.5',
        'hover:bg-slate-100 hover:text-[#041c3a] disabled:pointer-events-none disabled:opacity-30',
        danger && 'hover:bg-red-50 hover:text-red-600',
      )}
    >
      {children}
    </button>
  );
}

function Panel({
  title,
  icon,
  action,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-3.5">
        <span className="text-[#ed6425]">{icon}</span>
        <h2 className="text-sm font-bold text-[#041c3a]">{title}</h2>
        {action && <div className="ml-auto">{action}</div>}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}
