import { supabase } from '@/lib/supabase';

export type MailAudience = 'confirmed' | 'waitlist';

export type MailFailure = { email: string; error: string };

export type MailChunkResult = {
  sent: number;
  failed: number;
  failures: MailFailure[];
  total: number;
};

/** Aantal ontvangers per request (houdt elke serverless call ruim onder de timeout). */
export const MAIL_CHUNK_SIZE = 20;

/** Variabelen die in onderwerp en bericht vervangen worden per ontvanger. */
export const MAIL_VARIABLES: { key: string; label: string; example: string }[] = [
  { key: 'voornaam', label: 'Voornaam', example: 'Steve' },
  { key: 'naam', label: 'Volledige naam', example: 'Steve Jobs' },
  { key: 'event', label: 'Eventnaam', example: 'Macintosh 128k Introduction' },
  { key: 'datum', label: 'Datum event', example: 'dinsdag 24 januari 1984' },
  { key: 'starttijd', label: 'Startuur', example: '10:00' },
  { key: 'locatie', label: 'Locatie', example: 'Flint Center' },
  { key: 'ticket_link', label: 'Ticketlink (AFC-tickets)', example: 'https://…/ticket/…' },
];

export function mailingPath(eventId?: string, audience?: MailAudience): string {
  const params = new URLSearchParams();
  if (eventId) params.set('event', eventId);
  if (audience) params.set('audience', audience);
  const qs = params.toString();
  return qs ? `/mailing?${qs}` : '/mailing';
}

async function authHeader(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error('Je bent niet ingelogd.');
  }
  return `Bearer ${data.session.access_token}`;
}

async function postMail(body: Record<string, unknown>): Promise<MailChunkResult> {
  const res = await fetch('/api/mail', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: await authHeader(),
    },
    body: JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => ({}))) as MailChunkResult & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Mail versturen mislukt (${res.status}).`);
  }
  return payload;
}

/** Stuurt één testmail naar het e-mailadres van de ingelogde gebruiker. */
export function sendTestMail(input: { eventId?: string; subject: string; html: string }) {
  return postMail({ mode: 'test', ...input });
}

/**
 * Verstuurt een bulkmail in stukken van MAIL_CHUNK_SIZE ontvangers.
 * `onProgress` krijgt na elk stuk de tussenstand.
 */
export async function sendBulkMail(
  input: {
    eventId: string;
    audience: MailAudience;
    sources?: string[];
    registrationIds: string[];
    subject: string;
    html: string;
  },
  onProgress?: (done: number, total: number) => void,
): Promise<MailChunkResult> {
  const { registrationIds, ...rest } = input;
  const total: MailChunkResult = { sent: 0, failed: 0, failures: [], total: 0 };

  for (let i = 0; i < registrationIds.length; i += MAIL_CHUNK_SIZE) {
    const chunk = registrationIds.slice(i, i + MAIL_CHUNK_SIZE);
    const result = await postMail({ mode: 'bulk', ...rest, registrationIds: chunk });
    total.sent += result.sent;
    total.failed += result.failed;
    total.total += result.total;
    total.failures.push(...result.failures);
    onProgress?.(Math.min(i + chunk.length, registrationIds.length), registrationIds.length);
  }
  return total;
}

/** Bewaart een verzonden mailing in de historiek (faalt stil als de tabel nog niet bestaat). */
export async function logMailing(entry: {
  event_id: string;
  audience: MailAudience;
  sources: string[];
  subject: string;
  html: string;
  sent_count: number;
  failed_count: number;
}) {
  const { data } = await supabase.auth.getUser();
  const { error } = await supabase.from('mail_log').insert({
    ...entry,
    sent_by: data.user?.id ?? null,
    sent_by_email: data.user?.email ?? null,
  });
  if (error) console.warn('mail_log niet opgeslagen:', error.message);
}

export type MailLogEntry = {
  id: string;
  event_id: string;
  audience: MailAudience;
  sources: string[] | null;
  subject: string;
  html: string;
  sent_count: number;
  failed_count: number;
  sent_by_email: string | null;
  created_at: string;
};
