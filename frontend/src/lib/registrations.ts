import type { Registration } from '@/types/event';

const TIME_ZONE = 'Europe/Brussels';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Telt mee in cijfers: niet uitgeschreven en niet op de wachtlijst. */
export function isActiveRegistration(reg: {
  cancelled_at?: string | null;
  is_waitlisted?: boolean | null;
}): boolean {
  return !reg.cancelled_at && !reg.is_waitlisted;
}

type MomentFields = Pick<Registration, 'bron' | 'ingediend_op' | 'ingeschreven_op' | 'registered_at'>;

/**
 * Exact tijdstip van inschrijven, of null als dat niet bekend is.
 * registered_at is enkel bij AFC Ticketing het echte moment; bij imports en
 * manuele invoer is het het moment waarop de rij is toegevoegd.
 */
export function registrationMoment(reg: MomentFields): Date | null {
  const raw = reg.bron === 'afc_ticket' ? reg.registered_at : reg.ingediend_op;
  if (!raw) return null;
  const date = new Date(raw.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date;
}

const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

/** Datum (YYYY-MM-DD), uur (0-23) en weekdag (0 = zondag) in Belgische tijd. */
export function brusselsParts(date: Date): { day: string; hour: number; weekday: number } {
  const parts = partsFormat.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = `${get('year')}-${get('month')}-${get('day')}`;
  return { day, hour: Number(get('hour')), weekday: new Date(`${day}T00:00:00Z`).getUTCDay() };
}

/** Dag van inschrijven (YYYY-MM-DD); valt terug op de datum zonder uur van TicketTailor. */
export function registrationDay(reg: MomentFields): string | null {
  const moment = registrationMoment(reg);
  if (moment) return brusselsParts(moment).day;
  return reg.ingeschreven_op ? reg.ingeschreven_op.slice(0, 10) : null;
}

/** Kalenderdagen tussen inschrijving en event; null als een van beide datums ontbreekt. */
export function daysBeforeEvent(reg: MomentFields, eventDate: string | null | undefined): number | null {
  const day = registrationDay(reg);
  if (!day || !eventDate) return null;
  return Math.round((Date.parse(eventDate.slice(0, 10)) - Date.parse(day)) / DAY_MS);
}
