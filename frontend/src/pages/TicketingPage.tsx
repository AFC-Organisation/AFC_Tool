import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ExternalLink,
  FileCheck2,
  ListOrdered,
  Loader2,
  Mail,
  MoreHorizontal,
  QrCode,
  SlidersHorizontal,
  Ticket,
  ToggleLeft,
  ToggleRight,
  Users,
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
import { CheckinScanner } from '@/components/ticketing/CheckinScanner';
import { AttendeeTable } from '@/components/ticketing/AttendeeTable';
import { useAcademicYears } from '@/hooks/useAcademicYears';
import {
  computeTicketStats,
  updateEventTicketing,
  useTicketEvents,
  useTicketRegistrations,
} from '@/hooks/useTicketing';
import { isEventAcceptingRegistrations, ticketPublicPath } from '@/lib/ticketing';
import { EVENT_TYPE_LABELS } from '@/types/event';
import { cn } from '@/lib/utils';
import type { MailAudience } from '@/lib/mail';
import { mailingPath } from '@/lib/mail';

type TicketingTab = 'events' | 'scanner' | 'deelnemers';

export default function TicketingPage() {
  const navigate = useNavigate();
  const { years } = useAcademicYears();
  const currentYear = years.find((y) => y.is_huidig);
  const { events, loading: eventsLoading, error, refetch: refetchEvents } =
    useTicketEvents(currentYear?.id);
  const { registrations, loading: regsLoading, refetch: refetchRegs } =
    useTicketRegistrations('all');

  const [tab, setTab] = useState<TicketingTab>('events');
  const [busyId, setBusyId] = useState<string | null>(null);

  const yearRegs = useMemo(() => {
    const ids = new Set(events.map((e) => e.id));
    return registrations.filter((r) => ids.has(r.event_id));
  }, [registrations, events]);

  const yearStats = useMemo(() => computeTicketStats(yearRegs), [yearRegs]);
  const attendancePct =
    yearStats.total > 0 ? Math.round((yearStats.checkedIn / yearStats.total) * 100) : null;

  async function toggleOpen(eventId: string, currentlyOpen: boolean) {
    setBusyId(eventId);
    try {
      await updateEventTicketing(eventId, { ticket_is_open: !currentlyOpen });
      toast.success(currentlyOpen ? 'Inschrijvingen gesloten' : 'Inschrijvingen geopend');
      await refetchEvents();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Update mislukt');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleFlag(
    eventId: string,
    field: 'cv_required' | 'waitlist_enabled',
    currently: boolean,
  ) {
    setBusyId(`${eventId}-${field}`);
    try {
      await updateEventTicketing(eventId, { [field]: !currently });
      toast.success(
        field === 'cv_required'
          ? currently
            ? 'CV niet meer verplicht'
            : 'CV opnieuw verplicht'
          : currently
            ? 'Wachtlijst uitgeschakeld'
            : 'Wachtlijst ingeschakeld',
      );
      await refetchEvents();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Update mislukt');
    } finally {
      setBusyId(null);
    }
  }

  function openMail(eventId: string | undefined, audience: MailAudience) {
    navigate(mailingPath(eventId, audience));
  }

  return (
    <AppLayout
      title="Ticketing"
      subtitle="Hier kun je alles beheren inzake ticketing"
      actions={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-8 border-slate-200 text-[#041c3a] hover:bg-slate-50"
            disabled={events.length === 0}
            onClick={() => openMail(events[0]?.id, 'confirmed')}
          >
            <Mail className="h-3.5 w-3.5 text-slate-400" /> Bulkmail
          </Button>
          <Button asChild className="h-8 bg-[#ed6425] text-white hover:bg-[#d5571f]">
            <a href="/" target="_blank" rel="noreferrer">
              <ExternalLink className="h-3.5 w-3.5" /> Publieke site
            </a>
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* ── KPI strip ── */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Ingeschreven
            </p>
            <p className="mt-1 text-2xl font-bold text-[#041c3a] tabular-nums">{yearStats.total}</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Wachtlijst
            </p>
            <p className="mt-1 text-2xl font-bold text-[#041c3a] tabular-nums">
              {yearStats.waitlisted}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Aanwezig
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <p className="text-2xl font-bold text-[#041c3a] tabular-nums">
                {yearStats.checkedIn}
              </p>
              {attendancePct !== null && (
                <span className="text-xs font-medium text-emerald-700 tabular-nums">
                  {attendancePct}%
                </span>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Uitgeschreven
            </p>
            <p className="mt-1 text-2xl font-bold text-[#041c3a] tabular-nums">
              {yearStats.cancelled}
            </p>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Kon ticketdata niet laden</p>
              <p className="mt-0.5 text-xs text-amber-900/80">
                {error}. Controleer of de ticketing-migratie uitgevoerd is.
              </p>
            </div>
          </div>
        )}

        {/* ── Tabbladen ── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Ticketing secties"
            className="inline-flex items-center rounded-lg border border-slate-200/80 bg-white p-1 shadow-2xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'events'}
              onClick={() => setTab('events')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab === 'events'
                  ? 'bg-[#041c3a] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-[#041c3a]',
              )}
            >
              <Ticket className="h-3.5 w-3.5" />
              Evenementen
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                  tab === 'events' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500',
                )}
              >
                {events.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'scanner'}
              onClick={() => setTab('scanner')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab === 'scanner'
                  ? 'bg-[#041c3a] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-[#041c3a]',
              )}
            >
              <QrCode className="h-3.5 w-3.5" />
              Check-in scanner
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'deelnemers'}
              onClick={() => setTab('deelnemers')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab === 'deelnemers'
                  ? 'bg-[#041c3a] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-[#041c3a]',
              )}
            >
              <Users className="h-3.5 w-3.5" />
              Deelnemers
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                  tab === 'deelnemers' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500',
                )}
              >
                {yearRegs.length}
              </span>
            </button>
          </div>

          {currentYear && (
            <span className="text-xs text-slate-400">
              Academiejaar{' '}
              <strong className="font-medium text-slate-600">{currentYear.naam}</strong>
            </span>
          )}
        </div>

        {/* ── Tab 1: Events ── */}
        {tab === 'events' && (
          <>
            {eventsLoading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-[#ed6425]" /> Events laden…
              </div>
            ) : events.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#041c3a]/10 bg-[#041c3a]/5">
                  <Ticket className="h-5 w-5 text-[#041c3a]/55" />
                </div>
                <p className="text-sm font-semibold text-[#041c3a]">
                  Geen events met actieve ticketing
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Schakel ticketing in bij een evenement om inschrijvingen en tickets te beheren.
                </p>
                <Button
                  asChild
                  size="sm"
                  className="mt-4 bg-[#041c3a] text-white hover:bg-[#041c3a]/90"
                >
                  <Link to="/evenementen">Naar Evenementen</Link>
                </Button>
              </div>
            ) : (
              <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                <ul className="divide-y divide-slate-100">
                  {events.map((event) => {
                    const open = isEventAcceptingRegistrations(event);
                    const eventRegs = registrations.filter((r) => r.event_id === event.id);
                    const s = computeTicketStats(eventRegs);
                    const cvOn = event.cv_required !== false;
                    const waitOn = Boolean(event.waitlist_enabled);
                    const rowBusy =
                      busyId === event.id ||
                      busyId === `${event.id}-cv_required` ||
                      busyId === `${event.id}-waitlist_enabled`;

                    return (
                      <li
                        key={event.id}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-slate-50/50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                                open
                                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                                  : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80',
                              )}
                            >
                              <span
                                className={cn(
                                  'h-1.5 w-1.5 rounded-full',
                                  open ? 'bg-emerald-500' : 'bg-slate-400',
                                )}
                              />
                              {open ? 'Open' : 'Gesloten'}
                            </span>

                            <span className="rounded border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                              {EVENT_TYPE_LABELS[event.type]}
                            </span>

                            {cvOn && (
                              <span className="rounded bg-[#ed6425]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#c9561f]">
                                CV verplicht
                              </span>
                            )}

                            {waitOn && (
                              <span className="rounded bg-[#ed6425]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#c9561f]">
                                Wachtlijst aan
                              </span>
                            )}

                            {event.ticket_slug && (
                              <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
                                /events/{event.ticket_slug}
                              </span>
                            )}
                          </div>

                          <p className="mt-1 truncate text-sm font-semibold text-[#041c3a]">
                            {event.titel}
                          </p>

                          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-400 tabular-nums">
                            <span>
                              <strong className="font-semibold text-[#041c3a]">{s.total}</strong>{' '}
                              bevestigd
                              {event.max_deelnemers != null && ` / ${event.max_deelnemers}`}
                            </span>
                            <span>·</span>
                            <span>{s.waitlisted} wachtlijst</span>
                            <span>·</span>
                            <span>{s.checkedIn} aanwezig</span>
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-8 border-slate-200 text-xs text-[#041c3a]"
                          >
                            <Link to={`/ticketing/${event.id}`}>
                              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                              Instellingen
                            </Link>
                          </Button>

                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 border-slate-200 text-xs text-[#041c3a]"
                            onClick={() => openMail(event.id, 'confirmed')}
                          >
                            <Mail className="h-3.5 w-3.5 text-slate-400" />
                            Mail
                          </Button>

                          <Button
                            size="sm"
                            variant="outline"
                            disabled={rowBusy}
                            onClick={() => toggleOpen(event.id, Boolean(event.ticket_is_open))}
                            className="h-8 border-slate-200 text-xs text-slate-600 hover:text-[#041c3a]"
                          >
                            {event.ticket_is_open ? (
                              <>
                                <ToggleRight className="h-4 w-4 text-emerald-600" />
                                Sluiten
                              </>
                            ) : (
                              <>
                                <ToggleLeft className="h-4 w-4 text-slate-400" />
                                Openen
                              </>
                            )}
                          </Button>

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                className="h-8 w-8 text-slate-500 hover:text-[#041c3a]"
                                disabled={rowBusy}
                                aria-label="Meer acties"
                              >
                                {rowBusy ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <MoreHorizontal className="h-4 w-4" />
                                )}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-56 border-slate-200">
                              {event.ticket_slug && (
                                <DropdownMenuItem asChild className="cursor-pointer text-xs">
                                  <a
                                    href={ticketPublicPath(event.ticket_slug)}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                                    Publieke inschrijfpagina
                                  </a>
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem
                                onSelect={() => openMail(event.id, 'waitlist')}
                                disabled={s.waitlisted === 0}
                                className="cursor-pointer text-xs"
                              >
                                <ListOrdered className="h-3.5 w-3.5 text-slate-400" />
                                Wachtlijst mailen ({s.waitlisted})
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onSelect={() => void toggleFlag(event.id, 'cv_required', cvOn)}
                                className="cursor-pointer text-xs"
                              >
                                <FileCheck2 className="h-3.5 w-3.5 text-slate-400" />
                                {cvOn ? 'CV-vereiste uitzetten' : 'CV verplichten'}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() =>
                                  void toggleFlag(event.id, 'waitlist_enabled', waitOn)
                                }
                                className="cursor-pointer text-xs"
                              >
                                <ListOrdered className="h-3.5 w-3.5 text-slate-400" />
                                {waitOn ? 'Wachtlijst uitschakelen' : 'Wachtlijst inschakelen'}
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
          </>
        )}

        {/* ── Tab 2: Scanner ── */}
        {tab === 'scanner' && <CheckinScanner events={events} />}

        {/* ── Tab 3: Deelnemers ── */}
        {tab === 'deelnemers' && (
          <AttendeeTable
            events={events}
            registrations={yearRegs}
            loading={regsLoading}
            onChange={refetchRegs}
          />
        )}
      </div>
    </AppLayout>
  );
}
