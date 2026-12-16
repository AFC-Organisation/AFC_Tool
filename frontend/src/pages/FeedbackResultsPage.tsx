import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BarChart3,
  Copy,
  Download,
  List,
  Loader2,
  MessageSquareText,
  Pencil,
  Star,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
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
import { formatDateTime } from '@/lib/datetime';
import { copyFeedbackLink, FIELD_TYPE_LABELS, formStatus } from '@/lib/feedback';
import {
  deleteFeedbackResponse,
  fetchFeedbackForm,
  useFeedbackResponses,
} from '@/hooks/useFeedbackForms';
import type { FeedbackAnswer, FeedbackField, FeedbackForm, FeedbackResponse } from '@/types/feedback';

function answerToText(v: FeedbackAnswer | undefined): string {
  if (v === undefined || v === null) return '';
  return Array.isArray(v) ? v.join('; ') : String(v);
}

function downloadCsv(form: FeedbackForm, responses: FeedbackResponse[]) {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const header = ['Ingediend op', ...form.fields.map((f) => f.label)];
  const rows = responses.map((r) => [
    formatDateTime(r.submitted_at),
    ...form.fields.map((f) => answerToText(r.answers[f.id])),
  ]);
  const csv = '\uFEFF' + [header, ...rows].map((row) => row.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `feedback-${form.slug}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function FeedbackResultsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [form, setForm] = useState<FeedbackForm | null>(null);
  const { responses, loading, refetch } = useFeedbackResponses(id);
  const [view, setView] = useState<'samenvatting' | 'individueel'>('samenvatting');
  const [toDeleteId, setToDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!id) return;
    fetchFeedbackForm(id)
      .then((f) => (f ? setForm(f) : navigate('/feedback', { replace: true })))
      .catch((err: unknown) => toast.error(err instanceof Error ? err.message : 'Laden mislukt'));
  }, [id, navigate]);

  async function confirmRemoveResponse() {
    if (!toDeleteId) return;
    const rid = toDeleteId;
    setToDeleteId(null);
    setDeleting(true);
    try {
      await deleteFeedbackResponse(rid);
      toast.success('Antwoord verwijderd');
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verwijderen mislukt');
    } finally {
      setDeleting(false);
    }
  }

  if (!form) {
    return (
      <AppLayout title="Antwoorden" subtitle="Laden…">
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-[#ed6425]" /> Antwoorden laden…
        </div>
      </AppLayout>
    );
  }

  const status = formStatus(form);
  const latestResponse = responses[0]?.submitted_at;

  return (
    <AppLayout
      title={form.titel}
      subtitle={`Feedbackantwoorden · ${
        status === 'open' ? 'open tot' : status === 'gesloten' ? 'gesloten op' : 'concept, sluit op'
      } ${formatDateTime(form.closes_at)}`}
      actions={
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="h-8 border-slate-200 text-slate-600 hover:text-[#041c3a]"
            onClick={() => navigate('/feedback')}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Terug
          </Button>
          <Button
            variant="outline"
            className="h-8 border-slate-200 text-[#041c3a]"
            onClick={() => copyFeedbackLink(form.slug)}
          >
            <Copy className="h-3.5 w-3.5 text-slate-400" /> Link
          </Button>
          <Button
            variant="outline"
            className="h-8 border-slate-200 text-[#041c3a]"
            onClick={() => navigate(`/feedback/${form.id}`)}
          >
            <Pencil className="h-3.5 w-3.5 text-slate-400" /> Bewerken
          </Button>
          <Button
            className="h-8 bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
            disabled={responses.length === 0}
            onClick={() => downloadCsv(form, responses)}
          >
            <Download className="h-3.5 w-3.5" /> Exporteer CSV
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* ── KPI strip ── */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Antwoorden
            </p>
            <p className="mt-1 text-2xl font-bold text-[#041c3a] tabular-nums">{responses.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Status
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
                  status === 'open'
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                    : status === 'concept'
                      ? 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80'
                      : 'bg-[#041c3a]/6 text-[#041c3a] ring-1 ring-[#041c3a]/10',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    status === 'open'
                      ? 'bg-emerald-500'
                      : status === 'concept'
                        ? 'bg-slate-400'
                        : 'bg-[#041c3a]/60',
                  )}
                />
                {status === 'open' ? 'Open' : status === 'concept' ? 'Concept' : 'Gesloten'}
              </span>
              <span className="text-xs text-slate-400 tabular-nums">
                {form.fields.length} {form.fields.length === 1 ? 'vraag' : 'vragen'}
              </span>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Laatste antwoord
            </p>
            <p className="mt-1.5 text-sm font-semibold text-[#041c3a] tabular-nums">
              {latestResponse ? formatDateTime(latestResponse) : 'Nog geen antwoorden'}
            </p>
          </div>
        </div>

        {/* ── Weergave-tabs ── */}
        <div
          role="tablist"
          aria-label="Weergave antwoorden"
          className="inline-flex items-center rounded-lg border border-slate-200/80 bg-white p-1 shadow-2xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'samenvatting'}
            onClick={() => setView('samenvatting')}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              view === 'samenvatting'
                ? 'bg-[#041c3a] text-white shadow-2xs'
                : 'text-slate-600 hover:text-[#041c3a]',
            )}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Samenvatting
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'individueel'}
            onClick={() => setView('individueel')}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              view === 'individueel'
                ? 'bg-[#041c3a] text-white shadow-2xs'
                : 'text-slate-600 hover:text-[#041c3a]',
            )}
          >
            <List className="h-3.5 w-3.5" />
            Individueel
            {responses.length > 0 && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                  view === 'individueel'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600',
                )}
              >
                {responses.length}
              </span>
            )}
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#ed6425]" /> Antwoorden laden…
          </div>
        ) : responses.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#041c3a]/10 bg-[#041c3a]/5">
              <MessageSquareText className="h-5 w-5 text-[#041c3a]/50" />
            </div>
            <p className="text-sm font-semibold text-[#041c3a]">Nog geen antwoorden</p>
            <p className="mt-1 text-xs text-slate-400">
              Deel de publieke link of maak een QR-code om feedback te verzamelen.
            </p>
          </div>
        ) : view === 'samenvatting' ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {form.fields.map((field) => (
              <FieldSummary key={field.id} field={field} responses={responses} />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {responses.map((r, i) => (
              <article
                key={r.id}
                className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs"
              >
                <header className="flex items-center justify-between border-b border-slate-100 bg-slate-50/50 px-5 py-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#041c3a] tabular-nums">
                      #{responses.length - i}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500 tabular-nums">
                      {formatDateTime(r.submitted_at)}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setToDeleteId(r.id)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Verwijderen
                  </button>
                </header>
                <dl className="grid gap-x-6 gap-y-3.5 p-5 sm:grid-cols-2">
                  {form.fields.map((f) => (
                    <div key={f.id}>
                      <dt className="text-[11px] font-medium text-slate-400">{f.label}</dt>
                      <dd className="mt-0.5 whitespace-pre-line text-sm text-[#041c3a]">
                        {answerToText(r.answers[f.id]) || <span className="text-slate-300">—</span>}
                        {(f.type === 'stars' || f.type === 'scale') &&
                          typeof r.answers[f.id] === 'number' && (
                            <span className="ml-0.5 text-xs text-slate-400 tabular-nums">
                              / {f.max}
                            </span>
                          )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        )}
      </div>

      <AlertDialog open={Boolean(toDeleteId)} onOpenChange={(open) => !open && setToDeleteId(null)}>
        <AlertDialogContent className="max-w-md border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#041c3a]">Antwoord verwijderen?</AlertDialogTitle>
            <AlertDialogDescription>
              Dit antwoord wordt definitief verwijderd. Deze actie kan niet ongedaan gemaakt worden.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmRemoveResponse}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Verwijderen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}

function FieldSummary({
  field,
  responses,
}: {
  field: FeedbackField;
  responses: FeedbackResponse[];
}) {
  const values = useMemo(
    () => responses.map((r) => r.answers[field.id]).filter((v) => v !== undefined && v !== ''),
    [responses, field.id],
  );

  let body: React.ReactNode;
  if (field.type === 'stars' || field.type === 'scale') {
    const nums = values.filter((v): v is number => typeof v === 'number');
    const min = field.type === 'stars' ? 1 : (field.min ?? 0);
    const max = field.max ?? 5;
    const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
    const counts = Array.from(
      { length: max - min + 1 },
      (_, i) => nums.filter((n) => n === min + i).length,
    );
    const peak = Math.max(1, ...counts);
    body = (
      <>
        <div className="mb-4 flex items-baseline gap-2">
          <span className="text-3xl font-bold text-[#041c3a] tabular-nums">
            {nums.length ? avg.toFixed(1) : '–'}
          </span>
          <span className="text-xs text-slate-400 tabular-nums">/ {max} gemiddeld</span>
          {field.type === 'stars' && nums.length > 0 && (
            <span className="ml-auto flex items-center gap-0.5">
              {Array.from({ length: max }, (_, i) => (
                <Star
                  key={i}
                  className={cn(
                    'h-3.5 w-3.5',
                    i + 1 <= Math.round(avg) ? 'fill-[#ed6425] text-[#ed6425]' : 'text-slate-200',
                  )}
                />
              ))}
            </span>
          )}
        </div>
        {counts.length <= 21 && (
          <div className="flex h-28 items-end gap-1.5 pt-2">
            {counts.map((c, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-[10px] text-slate-400 tabular-nums">{c || ''}</span>
                <div
                  className="w-full rounded-t bg-[#ed6425]/85 transition-all"
                  style={{ height: `${(c / peak) * 76}px`, minHeight: c ? 3 : 0 }}
                />
                <span className="text-[10px] font-medium text-slate-500 tabular-nums">
                  {min + i}
                </span>
              </div>
            ))}
          </div>
        )}
      </>
    );
  } else if (field.type === 'choice' || field.type === 'checkboxes') {
    const flat = values.flatMap((v) => (Array.isArray(v) ? v : [String(v)]));
    const options = [...new Set([...(field.options ?? []), ...flat])];
    const total = field.type === 'checkboxes' ? values.length : flat.length;
    body = (
      <div className="space-y-2.5">
        {options.map((opt) => {
          const c = flat.filter((v) => v === opt).length;
          const pct = total ? Math.round((c / total) * 100) : 0;
          return (
            <div key={opt}>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-[#041c3a]">{opt}</span>
                <span className="shrink-0 text-slate-400 tabular-nums">
                  {c} · {pct}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-[#041c3a]" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    );
  } else {
    const texts = values.map(String).filter((t) => t.trim());
    body =
      texts.length === 0 ? (
        <p className="text-xs text-slate-400">Geen ingevulde antwoorden.</p>
      ) : (
        <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-100">
          {texts.map((t, i) => (
            <li key={i} className="whitespace-pre-line px-3.5 py-2.5 text-xs leading-relaxed text-[#041c3a]">
              {t}
            </li>
          ))}
        </ul>
      );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#041c3a]">{field.label}</h3>
          <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
            {values.length} van {responses.length} beantwoord
          </p>
        </div>
        <span className="shrink-0 rounded border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
          {FIELD_TYPE_LABELS[field.type]}
        </span>
      </header>
      <div className="p-5">{body}</div>
    </section>
  );
}
