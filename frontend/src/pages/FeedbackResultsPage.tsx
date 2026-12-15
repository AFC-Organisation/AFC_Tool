import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Loader2, Pencil, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/datetime';
import { formStatus } from '@/lib/feedback';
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
  const csv = '﻿' + [header, ...rows].map((row) => row.map(esc).join(';')).join('\r\n');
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

  useEffect(() => {
    if (!id) return;
    fetchFeedbackForm(id)
      .then((f) => (f ? setForm(f) : navigate('/feedback', { replace: true })))
      .catch((err: unknown) => toast.error(err instanceof Error ? err.message : 'Laden mislukt'));
  }, [id, navigate]);

  async function removeResponse(rid: string) {
    if (!confirm('Dit antwoord definitief verwijderen? Dit kan niet ongedaan gemaakt worden.')) return;
    try {
      await deleteFeedbackResponse(rid);
      toast.success('Antwoord verwijderd');
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verwijderen mislukt');
    }
  }

  if (!form) {
    return (
      <AppLayout title="Antwoorden" subtitle="Laden…">
        <div className="flex items-center gap-2 py-12 text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Laden…
        </div>
      </AppLayout>
    );
  }

  const status = formStatus(form);

  return (
    <AppLayout
      title={`Antwoorden · ${form.titel}`}
      subtitle={`${responses.length} antwoord${responses.length === 1 ? '' : 'en'} · ${
        status === 'open' ? 'open tot' : status === 'gesloten' ? 'gesloten sinds' : 'concept, sluit'
      } ${formatDateTime(form.closes_at)}`}
      actions={
        <div className="flex items-center gap-2">
          <Button variant="outline" className="h-8" onClick={() => navigate('/feedback')}>
            <ArrowLeft className="h-3.5 w-3.5" /> Terug
          </Button>
          <Button variant="outline" className="h-8" onClick={() => navigate(`/feedback/${form.id}`)}>
            <Pencil className="h-3.5 w-3.5" /> Bewerken
          </Button>
          <Button
            className="h-8 bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
            disabled={responses.length === 0}
            onClick={() => downloadCsv(form, responses)}
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
        </div>
      }
    >
      <div className="mx-auto max-w-screen-xl space-y-6">
        <div className="flex gap-2">
          {(['samenvatting', 'individueel'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize',
                view === v ? 'border-[#041c3a] bg-[#041c3a] text-white' : 'border-slate-200 bg-white text-slate-600',
              )}
            >
              {v}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-12 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Laden…
          </div>
        ) : responses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center text-sm text-slate-500">
            Nog geen antwoorden. Deel de link of QR-code om feedback te verzamelen.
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
              <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-500">
                    #{responses.length - i} · {formatDateTime(r.submitted_at)}
                  </p>
                  <button
                    type="button"
                    onClick={() => removeResponse(r.id)}
                    className="flex items-center gap-1 text-xs text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Verwijderen
                  </button>
                </div>
                <dl className="grid gap-3 sm:grid-cols-2">
                  {form.fields.map((f) => (
                    <div key={f.id}>
                      <dt className="text-xs text-slate-400">{f.label}</dt>
                      <dd className="whitespace-pre-line text-sm text-[#041c3a]">
                        {answerToText(r.answers[f.id]) || <span className="text-slate-300">—</span>}
                        {(f.type === 'stars' || f.type === 'scale') && typeof r.answers[f.id] === 'number' && (
                          <span className="text-slate-400">/{f.max}</span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}

function FieldSummary({ field, responses }: { field: FeedbackField; responses: FeedbackResponse[] }) {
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
    const counts = Array.from({ length: max - min + 1 }, (_, i) => nums.filter((n) => n === min + i).length);
    const peak = Math.max(1, ...counts);
    body = (
      <>
        <div className="mb-4 flex items-end gap-2">
          <span className="text-4xl font-black text-[#041c3a]">{nums.length ? avg.toFixed(1) : '–'}</span>
          <span className="pb-1 text-sm text-slate-400">/ {max} gemiddeld</span>
          {field.type === 'stars' && nums.length > 0 && (
            <span className="ml-2 flex pb-1.5">
              {Array.from({ length: max }, (_, i) => (
                <Star
                  key={i}
                  className={cn(
                    'h-4 w-4',
                    i + 1 <= Math.round(avg) ? 'fill-[#ed6425] text-[#ed6425]' : 'text-slate-200',
                  )}
                />
              ))}
            </span>
          )}
        </div>
        {counts.length <= 21 && (
          <div className="flex h-28 items-end gap-1">
            {counts.map((c, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-[10px] text-slate-400">{c || ''}</span>
                <div
                  className="w-full rounded-t bg-[#ed6425]/80"
                  style={{ height: `${(c / peak) * 80}px`, minHeight: c ? 3 : 0 }}
                />
                <span className="text-[10px] font-medium text-slate-500">{min + i}</span>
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
      <div className="space-y-2">
        {options.map((opt) => {
          const c = flat.filter((v) => v === opt).length;
          const pct = total ? Math.round((c / total) * 100) : 0;
          return (
            <div key={opt}>
              <div className="mb-0.5 flex justify-between text-xs">
                <span className="text-[#041c3a]">{opt}</span>
                <span className="text-slate-400">
                  {c} · {pct}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-[#041c3a]" style={{ width: `${pct}%` }} />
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
        <p className="text-sm text-slate-400">Geen antwoorden.</p>
      ) : (
        <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {texts.map((t, i) => (
            <li key={i} className="whitespace-pre-line rounded-lg bg-slate-50 px-3 py-2 text-sm text-[#041c3a]">
              {t}
            </li>
          ))}
        </ul>
      );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-sm font-bold text-[#041c3a]">{field.label}</h3>
      <p className="mb-4 text-xs text-slate-400">
        {values.length} van {responses.length} beantwoord
      </p>
      {body}
    </section>
  );
}
