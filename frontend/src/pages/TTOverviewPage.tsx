import { useMemo, useState } from 'react';
import {
  Archive,
  CalendarDays,
  ExternalLink,
  Search,
  Users,
} from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import snapshot from '@/data/ticketTailorSnapshot.json';

type SnapshotEvent = {
  id: string;
  name: string;
  status: string;
  startIso: string | null;
  startFormatted: string | null;
  startUnix: number;
  totalIssuedTickets: number;
  totalOrders: number;
  url: string | null;
};

const SNAPSHOT_EVENTS: SnapshotEvent[] = snapshot.events;

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  published: 'Published',
  close_sales: 'Sales closed',
};

function statusBadgeClass(status: string) {
  switch (status) {
    case 'published':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'close_sales':
      return 'border-[#ed6425]/25 bg-[#ed6425]/10 text-[#ed6425]';
    case 'draft':
      return 'border-slate-200 bg-slate-100 text-slate-600';
    default:
      return 'border-slate-200 bg-white text-slate-600';
  }
}

function formatDate(event: SnapshotEvent) {
  if (!event.startIso) return event.startFormatted ?? '—';
  try {
    return new Intl.DateTimeFormat('nl-BE', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(event.startIso));
  } catch {
    return event.startFormatted ?? '—';
  }
}

function formatSnapshotDate(iso: string) {
  try {
    return new Intl.DateTimeFormat('nl-BE', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function TTOverviewPage() {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return SNAPSHOT_EVENTS;
    return SNAPSHOT_EVENTS.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q) ||
        e.status.toLowerCase().includes(q),
    );
  }, [search]);

  const totalIssued = useMemo(
    () => SNAPSHOT_EVENTS.reduce((sum, e) => sum + e.totalIssuedTickets, 0),
    [],
  );

  return (
    <AppLayout
      title="[OUD] TicketTailor Overview"
      subtitle="Deze pagina bestaat nog voor historische data te kunnen raadplegen, alles van ticketing is nu natively-geïmplementeerd in de tool."
    >
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              <CalendarDays className="h-3.5 w-3.5" />
              Events
            </div>
            <p className="mt-2 text-2xl font-bold text-[#041c3a]">
              {SNAPSHOT_EVENTS.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              <Users className="h-3.5 w-3.5" />
              Inschrijvingen
            </div>
            <p className="mt-2 text-2xl font-bold text-[#041c3a]">
              {totalIssued}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2 lg:col-span-1">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              <Archive className="h-3.5 w-3.5" />
              Bron
            </div>
            <p className="mt-2 text-sm font-medium text-[#041c3a]">
              "Snapshot" van TicketTailor-data, gemaakt op {formatSnapshotDate(snapshot.capturedAt)}
            </p>
          </div>
        </div>

        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Zoek op naam, id of status…"
            className="pl-8"
          />
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                <TableHead className="pl-4">Event</TableHead>
                <TableHead>Datum</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Inschrijvingen</TableHead>
                <TableHead className="pr-4 text-right">Orders</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center text-slate-500">
                    Geen events gevonden.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="max-w-[320px] pl-4 whitespace-normal">
                      <div className="font-medium text-[#041c3a]">{event.name}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono">{event.id}</span>
                        {event.url && (
                          <a
                            href={event.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#ed6425] hover:underline"
                          >
                            Link
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-slate-600">
                      {formatDate(event)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={statusBadgeClass(event.status)}
                      >
                        {STATUS_LABELS[event.status] ?? event.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <span className="text-base font-semibold text-[#041c3a]">
                        {event.totalIssuedTickets}
                      </span>
                    </TableCell>
                    <TableCell className="pr-4 text-right text-slate-600">
                      {event.totalOrders}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </AppLayout>
  );
}
