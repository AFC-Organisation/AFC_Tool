import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  CalendarClock,
  Copy,
  ExternalLink,
  Loader2,
  MessageSquareDiff,
  MoreHorizontal,
  Pencil,
  Plus,
  QrCode,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { formatDateTime } from '@/lib/datetime';
import { copyFeedbackLink, feedbackPublicPath, formStatus } from '@/lib/feedback';
import {
  deleteFeedbackForm,
  patchFeedbackForm,
  useFeedbackForms,
  type FeedbackFormWithCount,
} from '@/hooks/useFeedbackForms';
import type { FeedbackFormStatus } from '@/types/feedback';

const STATUS_STYLE: Record<
  FeedbackFormStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  open: {
    label: 'Open',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
    dotClass: 'bg-emerald-500',
  },
  concept: {
    label: 'Concept',
    badgeClass: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80',
    dotClass: 'bg-slate-400',
  },
  gesloten: {
    label: 'Gesloten',
    badgeClass: 'bg-[#041c3a]/6 text-[#041c3a] ring-1 ring-[#041c3a]/10',
    dotClass: 'bg-[#041c3a]/60',
  },
};

type Filter = 'alle' | FeedbackFormStatus;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'alle', label: 'Alle' },
  { id: 'open', label: 'Open' },
  { id: 'concept', label: 'Concept' },
  { id: 'gesloten', label: 'Gesloten' },
];

export default function FeedbackPage() {
  const navigate = useNavigate();
  const { forms, loading, error, refetch } = useFeedbackForms();
  const [filter, setFilter] = useState<Filter>('alle');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<FeedbackFormWithCount | null>(null);

  const counts = useMemo(
    () =>
      forms.reduce(
        (acc, f) => {
          acc[formStatus(f)] += 1;
          return acc;
        },
        { open: 0, concept: 0, gesloten: 0 } as Record<FeedbackFormStatus, number>,
      ),
    [forms],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return forms.filter((f) => {
      if (filter !== 'alle' && formStatus(f) !== filter) return false;
      if (!q) return true;
      return (
        f.titel.toLowerCase().includes(q) ||
        f.slug.toLowerCase().includes(q) ||
        (f.event_titel?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [forms, filter, query]);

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
      <div className="space-y-5">
        {/* ── Filterbalk + zoekveld ── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter op status"
            className="inline-flex flex-wrap items-center rounded-lg border border-slate-200/80 bg-white p-1 shadow-2xs"
          >
            {FILTERS.map((item) => {
              const count = item.id === 'alle' ? forms.length : counts[item.id];
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-[#041c3a] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-[#041c3a]',
                  )}
                >
                  {item.label}
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500',
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {forms.length > 0 && (
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Zoek formulier of event…"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-[#041c3a] shadow-2xs placeholder:text-slate-400 focus:border-[#041c3a]/40 focus:outline-none focus:ring-2 focus:ring-[#041c3a]/10"
              />
            </div>
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#ed6425]" /> Formulieren laden…
          </div>
        ) : visible.length === 0 && !error ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#041c3a]/10 bg-[#041c3a]/5">
              <MessageSquareDiff className="h-5 w-5 text-[#041c3a]/60" />
            </div>
            <p className="text-sm font-semibold text-[#041c3a]">
              {forms.length === 0
                ? 'Nog geen feedbackformulieren'
                : 'Geen formulieren gevonden'}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {forms.length === 0
                ? 'Maak een formulier aan, deel de link of QR-code en verzamel antwoorden.'
                : 'Pas je filter of zoekopdracht aan.'}
            </p>
            {forms.length === 0 && (
              <Button
                size="sm"
                className="mt-4 bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
                onClick={() => navigate('/feedback/nieuw')}
              >
                <Plus className="h-3.5 w-3.5" /> Eerste formulier maken
              </Button>
            )}
          </div>
        ) : (
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <ul className="divide-y divide-slate-100">
              {visible.map((form) => {
                const status = formStatus(form);
                const st = STATUS_STYLE[status];
                const isBusy = busy === form.id;
                return (
                  <li
                    key={form.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-slate-50/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                            st.badgeClass,
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', st.dotClass)} />
                          {st.label}
                        </span>
                        {form.event_titel && (
                          <span className="truncate text-xs font-medium text-slate-500">
                            {form.event_titel}
                          </span>
                        )}
                        <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
                          {feedbackPublicPath(form.slug)}
                        </span>
                      </div>

                      <Link
                        to={`/feedback/${form.id}`}
                        className="mt-1 block truncate text-sm font-semibold text-[#041c3a] hover:text-[#ed6425] transition-colors"
                      >
                        {form.titel}
                      </Link>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" />
                          {status === 'gesloten' ? 'Gesloten op' : 'Sluit op'}{' '}
                          <span className="tabular-nums">{formatDateTime(form.closes_at)}</span>
                        </span>
                        <span className="tabular-nums">
                          {form.fields.length} {form.fields.length === 1 ? 'vraag' : 'vragen'}
                        </span>
                        <span className="tabular-nums">
                          <strong className="font-semibold text-[#041c3a]">
                            {form.response_count}
                          </strong>{' '}
                          {form.response_count === 1 ? 'antwoord' : 'antwoorden'}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 border-slate-200 text-xs text-[#041c3a]"
                        onClick={() => navigate(`/feedback/${form.id}/antwoorden`)}
                      >
                        <BarChart3 className="h-3.5 w-3.5 text-slate-400" />
                        Antwoorden
                        {form.response_count > 0 && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#041c3a] tabular-nums">
                            {form.response_count}
                          </span>
                        )}
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 border-slate-200 text-xs text-slate-600 hover:text-[#041c3a]"
                        onClick={() => copyFeedbackLink(form.slug)}
                        title="Kopieer publieke link"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span className="hidden md:inline">Link</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 border-slate-200 text-xs text-slate-600 hover:text-[#041c3a]"
                        disabled={status !== 'open'}
                        title={
                          status !== 'open'
                            ? 'Enkel open formulieren kunnen een QR-code krijgen'
                            : 'Open in QR Generator'
                        }
                        onClick={() => navigate(`/qr?feedback=${form.id}`)}
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span className="hidden md:inline">QR</span>
                      </Button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="h-8 w-8 text-slate-500 hover:text-[#041c3a]"
                            disabled={isBusy}
                            aria-label="Meer acties"
                          >
                            {isBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <MoreHorizontal className="h-4 w-4" />
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52 border-slate-200">
                          <DropdownMenuItem
                            onSelect={() => navigate(`/feedback/${form.id}`)}
                            className="cursor-pointer text-xs"
                          >
                            <Pencil className="h-3.5 w-3.5 text-slate-400" />
                            Bewerken
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild className="cursor-pointer text-xs">
                            <a
                              href={feedbackPublicPath(form.slug)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                              Publieke pagina openen
                            </a>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => void toggleActive(form)}
                            className="cursor-pointer text-xs"
                          >
                            {form.is_active ? (
                              <>
                                <ToggleLeft className="h-3.5 w-3.5 text-slate-400" />
                                Terug naar concept
                              </>
                            ) : (
                              <>
                                <ToggleRight className="h-3.5 w-3.5 text-emerald-600" />
                                Publiceren
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setToDelete(form)}
                            className="cursor-pointer text-xs"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Verwijderen
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <AlertDialog open={Boolean(toDelete)} onOpenChange={(v) => !v && setToDelete(null)}>
        <AlertDialogContent className="max-w-md border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#041c3a]">Formulier verwijderen?</AlertDialogTitle>
            <AlertDialogDescription>
              “{toDelete?.titel}” wordt verwijderd en de publieke link werkt niet meer.
              {toDelete && toDelete.response_count > 0 && (
                <> De {toDelete.response_count} antwoorden blijven bewaard in de database.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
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
