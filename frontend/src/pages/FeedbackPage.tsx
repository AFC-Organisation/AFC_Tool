import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  CalendarClock,
  Copy,
  ExternalLink,
  Loader2,
  MessageSquareDiff,
  Pencil,
  Plus,
  QrCode,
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
import { copyFeedbackLink, feedbackPublicPath, formStatus } from '@/lib/feedback';
import {
  deleteFeedbackForm,
  patchFeedbackForm,
  useFeedbackForms,
  type FeedbackFormWithCount,
} from '@/hooks/useFeedbackForms';
import type { FeedbackFormStatus } from '@/types/feedback';

const STATUS_STYLE: Record<FeedbackFormStatus, { label: string; cls: string }> = {
  open: { label: 'Open', cls: 'bg-emerald-500 text-white' },
  concept: { label: 'Concept', cls: 'bg-slate-200 text-slate-600' },
  gesloten: { label: 'Gesloten', cls: 'bg-[#041c3a]/10 text-[#041c3a]' },
};

type Filter = 'alle' | FeedbackFormStatus;

export default function FeedbackPage() {
  const navigate = useNavigate();
  const { forms, loading, error, refetch } = useFeedbackForms();
  const [filter, setFilter] = useState<Filter>('alle');
  const [busy, setBusy] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<FeedbackFormWithCount | null>(null);

  const counts = forms.reduce(
    (acc, f) => {
      acc[formStatus(f)] += 1;
      return acc;
    },
    { open: 0, concept: 0, gesloten: 0 } as Record<FeedbackFormStatus, number>,
  );
  const visible = filter === 'alle' ? forms : forms.filter((f) => formStatus(f) === filter);

  async function toggleActive(form: FeedbackFormWithCount) {
    setBusy(form.id);
    try {
      await patchFeedbackForm(form.id, { is_active: !form.is_active });
      toast.success(form.is_active ? 'Formulier op concept gezet' : 'Formulier gepubliceerd');
      await refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bijwerken mislukt');
    } finally {
      setBusy(null);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    const form = toDelete;
    setToDelete(null);
    setBusy(form.id);
    try {
      await deleteFeedbackForm(form);
      toast.success('Formulier verwijderd');
      await refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verwijderen mislukt');
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppLayout
      title="Feedback"
      subtitle="Hier kun je feedbackformulieren opmaken, die je kunt sturen naar sprekers/ingeschrevenen/..."
      actions={
        <Button
          className="h-8 bg-[#ed6425] text-white hover:bg-[#d5571f]"
          onClick={() => navigate('/feedback/nieuw')}
        >
          <Plus className="h-3.5 w-3.5" /> Nieuw formulier
        </Button>
      }
    >
      <div className="mx-auto max-w-screen-xl space-y-6">
        <div className="flex flex-wrap gap-2">
          {(['alle', 'open', 'concept', 'gesloten'] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize transition',
                filter === f
                  ? 'border-[#041c3a] bg-[#041c3a] text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-[#041c3a]/40',
              )}
            >
              {f} <span className="ml-1 opacity-60">{f === 'alle' ? forms.length : counts[f]}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 py-12 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Laden…
          </div>
        ) : visible.length === 0 && !error ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#041c3a]/5">
              <MessageSquareDiff className="h-7 w-7 text-[#041c3a]" />
            </div>
            <p className="font-semibold text-[#041c3a]">
              {forms.length === 0 ? 'Nog geen feedbackformulieren' : 'Geen formulieren in deze selectie'}
            </p>
            {forms.length === 0 && (
              <>
                <p className="mt-1 text-sm text-slate-500">
                  Maak een formulier, deel de link of QR-code en bekijk hier de antwoorden.
                </p>
                <Button
                  className="mt-5 bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
                  onClick={() => navigate('/feedback/nieuw')}
                >
                  <Plus className="h-4 w-4" /> Eerste formulier maken
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-3">
            {visible.map((form) => {
              const status = formStatus(form);
              const st = STATUS_STYLE[status];
              return (
                <div key={form.id} className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold uppercase', st.cls)}>
                          {st.label}
                        </span>
                        {form.event_titel && (
                          <span className="truncate text-xs text-slate-500">{form.event_titel}</span>
                        )}
                      </div>
                      <Link
                        to={`/feedback/${form.id}`}
                        className="mt-1.5 block truncate font-bold text-[#041c3a] hover:underline"
                      >
                        {form.titel}
                      </Link>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span className="flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" />
                          {status === 'gesloten' ? 'Gesloten sinds' : 'Sluit op'} {formatDateTime(form.closes_at)}
                        </span>
                        <span>
                          {form.fields.length} vra{form.fields.length === 1 ? 'ag' : 'gen'} ·{' '}
                          <strong className="text-[#041c3a]">{form.response_count}</strong> antwoord
                          {form.response_count === 1 ? '' : 'en'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">{feedbackPublicPath(form.slug)}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => copyFeedbackLink(form.slug)}>
                        <Copy className="h-3.5 w-3.5" /> Kopieer link
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={status !== 'open'}
                        title={status !== 'open' ? 'Enkel open formulieren kunnen een QR-code krijgen' : undefined}
                        onClick={() => navigate(`/qr?feedback=${form.id}`)}
                      >
                        <QrCode className="h-3.5 w-3.5" /> QR
                      </Button>
                      <Button size="sm" variant="outline" asChild>
                        <a href={feedbackPublicPath(form.slug)} target="_blank" rel="noreferrer">
                          <ExternalLink className="h-3.5 w-3.5" /> Bekijk
                        </a>
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => navigate(`/feedback/${form.id}/antwoorden`)}>
                        <BarChart3 className="h-3.5 w-3.5" /> Antwoorden
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    <Button size="sm" variant="ghost" className="text-xs text-slate-600" onClick={() => navigate(`/feedback/${form.id}`)}>
                      <Pencil className="h-3.5 w-3.5" /> Bewerken
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs text-slate-600"
                      disabled={busy === form.id}
                      onClick={() => toggleActive(form)}
                    >
                      {form.is_active ? 'Terug naar concept' : 'Publiceren'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-xs text-red-500 hover:bg-red-50 hover:text-red-600"
                      disabled={busy === form.id}
                      onClick={() => setToDelete(form)}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Verwijderen
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AlertDialog open={Boolean(toDelete)} onOpenChange={(v) => !v && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Formulier verwijderen?</AlertDialogTitle>
            <AlertDialogDescription>
              “{toDelete?.titel}” wordt verwijderd en de link werkt niet meer.
              {toDelete && toDelete.response_count > 0 && (
                <> De {toDelete.response_count} antwoorden blijven bewaard in de database.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 text-white hover:bg-red-700">
              Verwijderen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
