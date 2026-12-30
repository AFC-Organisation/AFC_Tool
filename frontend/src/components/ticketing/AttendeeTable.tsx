import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  FileText,
  Loader2,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { foodLabel } from '@/lib/food';
import { formatDateTime } from '@/lib/datetime';
import {
  deleteTicketRegistration,
  getCvSignedUrl,
  promoteWaitlistRegistration,
  setCheckIn,
} from '@/hooks/useTicketing';
import type { Event, TicketRegistration } from '@/types/event';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { downloadCsv, registrationsToCsv } from '@/lib/ticketCsv';

type StatusFilter = 'all' | 'confirmed' | 'waitlist' | 'cancelled';

type PendingAction =
  | { kind: 'promote'; reg: TicketRegistration }
  | { kind: 'delete'; reg: TicketRegistration };

export function AttendeeTable({
  events,
  registrations,
  loading,
  onChange,
}: {
  events: Event[];
  registrations: TicketRegistration[];
  loading: boolean;
  onChange: () => void;
}) {
  const [eventFilter, setEventFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const eventNameById = useMemo(
    () => Object.fromEntries(events.map((e) => [e.id, e.titel])),
    [events],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return registrations.filter((r) => {
      if (eventFilter !== 'all' && r.event_id !== eventFilter) return false;
      if (statusFilter === 'confirmed' && (r.cancelled_at || r.is_waitlisted)) return false;
      if (statusFilter === 'waitlist' && (r.cancelled_at || !r.is_waitlisted)) return false;
      if (statusFilter === 'cancelled' && !r.cancelled_at) return false;
      if (!q) return true;
      return (
        (r.naam ?? '').toLowerCase().includes(q) ||
        (r.email ?? '').toLowerCase().includes(q) ||
        (r.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [registrations, eventFilter, statusFilter, query]);

  async function toggleCheckIn(reg: TicketRegistration) {
    if (reg.is_waitlisted) {
      toast.error('Wachtlijst-inschrijvingen kunnen niet inchecken.');
      return;
    }
    setBusyId(reg.id);
    try {
      const next = !(reg.checked_in || reg.checked_in_at);
      await setCheckIn(reg.id, next);
      onChange();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Check-in mislukt');
    } finally {
      setBusyId(null);
    }
  }

  async function executePending() {
    if (!pending) return;
    const action = pending;
    setPending(null);
    setBusyId(action.reg.id);
    try {
      if (action.kind === 'promote') {
        await promoteWaitlistRegistration(action.reg.id);
        toast.success('Gepromoveerd van wachtlijst');
      } else {
        await deleteTicketRegistration(action.reg.id);
        toast.success('Deelnemer verwijderd');
      }
      onChange();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : action.kind === 'promote'
            ? 'Promoveren mislukt'
            : 'Verwijderen mislukt',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function openCv(reg: TicketRegistration) {
    if (!reg.cv_path) {
      toast.error('Geen CV beschikbaar');
      return;
    }
    try {
      const url = await getCvSignedUrl(reg.cv_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'CV openen mislukt');
    }
  }

  function exportCsv() {
    const csv = registrationsToCsv(filtered, eventNameById);
    downloadCsv('afc-deelnemers.csv', csv);
  }

  return (
    <div className="space-y-4">
      {/* Filterbalk */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="w-full sm:w-56">
          <Select value={eventFilter} onValueChange={setEventFilter}>
            <SelectTrigger
              aria-label="Filter op event"
              className="w-full border-slate-200 bg-white text-xs text-[#041c3a] shadow-2xs data-[size=default]:h-9"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="all">Alle events</SelectItem>
              {events.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.titel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="w-full sm:w-44">
          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as StatusFilter)}
          >
            <SelectTrigger
              aria-label="Filter op status"
              className="w-full border-slate-200 bg-white text-xs text-[#041c3a] shadow-2xs data-[size=default]:h-9"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="all">Alle statussen</SelectItem>
              <SelectItem value="confirmed">Ingeschreven</SelectItem>
              <SelectItem value="waitlist">Wachtlijst</SelectItem>
              <SelectItem value="cancelled">Uitgeschreven</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Zoek op naam, e-mail of telefoon…"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-[#041c3a] shadow-2xs placeholder:text-slate-400 focus:border-[#041c3a]/40 focus:outline-none focus:ring-2 focus:ring-[#041c3a]/10"
          />
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={filtered.length === 0}
          onClick={exportCsv}
          className="h-9 border-slate-200 bg-white text-xs text-[#041c3a] shadow-2xs hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5 text-slate-400" />
          Exporteer CSV
          <span className="ml-0.5 text-slate-400 tabular-nums">({filtered.length})</span>
        </Button>
      </div>

      {/* Tabel */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-[#ed6425]" /> Deelnemers laden…
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70">
                  <th className="px-5 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Deelnemer
                  </th>
                  <th className="px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Event
                  </th>
                  <th className="hidden px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400 md:table-cell">
                    Eten
                  </th>
                  <th className="hidden px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400 xl:table-cell">
                    Doelgroep
                  </th>
                  <th className="px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Status
                  </th>
                  <th className="hidden px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-400 lg:table-cell">
                    Ingeschreven
                  </th>
                  <th className="px-5 py-2.5 text-right text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Acties
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((reg) => {
                  const checked = Boolean(reg.checked_in || reg.checked_in_at);
                  const cancelled = Boolean(reg.cancelled_at);
                  const waitlisted = Boolean(reg.is_waitlisted) && !cancelled;
                  return (
                    <tr key={reg.id} className="transition-colors hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="text-sm font-medium text-[#041c3a]">{reg.naam}</p>
                        <p className="text-xs text-slate-400">
                          {reg.email}
                          {reg.phone ? ` · ${reg.phone}` : ''}
                        </p>
                      </td>
                      <td className="max-w-[200px] truncate px-4 py-3 text-xs text-slate-600">
                        {eventNameById[reg.event_id] ?? '—'}
                      </td>
                      <td className="hidden px-4 py-3 text-xs text-slate-500 md:table-cell">
                        {foodLabel(reg.food_preference ?? '') || '—'}
                      </td>
                      <td className="hidden max-w-[220px] px-4 py-3 text-xs text-slate-500 xl:table-cell">
                        <p
                          className="truncate"
                          title={[reg.instelling, reg.faculteit].filter(Boolean).join(' · ')}
                        >
                          {[reg.study_program, reg.studiejaar].filter(Boolean).join(' · ') || '—'}
                        </p>
                        {reg.instelling ? <p className="truncate">{reg.instelling}</p> : null}
                        {reg.hoe_gevonden ? (
                          <p className="truncate text-slate-400">via {reg.hoe_gevonden}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        {cancelled ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 ring-1 ring-red-200/70">
                            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                            Uitgeschreven
                          </span>
                        ) : waitlisted ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ed6425]/10 px-2 py-0.5 text-[11px] font-medium text-[#c9561f] ring-1 ring-[#ed6425]/20">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#ed6425]" />
                            Wachtlijst
                          </span>
                        ) : checked ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200/70">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Aanwezig
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#041c3a]/6 px-2 py-0.5 text-[11px] font-medium text-[#041c3a] ring-1 ring-[#041c3a]/10">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#041c3a]" />
                            Ingeschreven
                          </span>
                        )}
                      </td>
                      <td className="hidden px-4 py-3 text-xs text-slate-400 tabular-nums lg:table-cell">
                        {formatDateTime(reg.registered_at)}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {reg.cv_path && (
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => void openCv(reg)}
                              title="CV openen"
                              aria-label="CV openen"
                              className="h-7 w-7 text-slate-500 hover:text-[#041c3a]"
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {waitlisted && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busyId === reg.id}
                              onClick={() => setPending({ kind: 'promote', reg })}
                              className="h-7 border-slate-200 px-2 text-xs text-[#041c3a]"
                              title="Promoveer naar bevestigd ticket"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5 text-[#ed6425]" />
                              Promoveer
                            </Button>
                          )}
                          {!cancelled && !waitlisted && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busyId === reg.id}
                              onClick={() => void toggleCheckIn(reg)}
                              className="h-7 border-slate-200 px-2.5 text-xs text-[#041c3a]"
                            >
                              {checked ? 'Ongedaan' : 'Check-in'}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            disabled={busyId === reg.id}
                            onClick={() => setPending({ kind: 'delete', reg })}
                            title="Verwijderen"
                            aria-label="Verwijderen"
                            className="h-7 w-7 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-12 text-center text-xs text-slate-400">
                      Geen deelnemers gevonden voor deze selectie.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Bevestigingsdialog voor promoveren / verwijderen */}
      <AlertDialog open={Boolean(pending)} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent className="max-w-md border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#041c3a]">
              {pending?.kind === 'promote'
                ? 'Promoveren van wachtlijst?'
                : 'Deelnemer verwijderen?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === 'promote'
                ? `${pending.reg.naam} wordt verplaatst van de wachtlijst naar een bevestigd ticket.`
                : `De inschrijving van ${pending?.reg.naam ?? 'deze deelnemer'} wordt definitief verwijderd.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void executePending()}
              className={
                pending?.kind === 'delete'
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#ed6425] text-white hover:bg-[#d5571f]'
              }
            >
              {pending?.kind === 'promote' ? 'Promoveer' : 'Verwijderen'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
