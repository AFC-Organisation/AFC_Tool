/**
 * POST /api/mail — bulkmail via de Postal HTTP API naar ingeschrevenen / wachtlijst.
 *
 * Importeert niets uit src/, zodat Vercel dit als losse serverless function kan
 * bundelen. Lokaal gebruikt vite.config.ts dezelfde `handleMailRequest` als
 * middleware, dus `npm run dev` werkt ook.
 *
 * Supabase wordt via REST aangesproken met het token van de ingelogde gebruiker,
 * zodat RLS gewoon van toepassing blijft (geen service-role key nodig).
 * Enkel AFC-leden mogen mailen; de database beslist wie dat is (is_afc_member).
 */
// Bewust `xss` en niet `sanitize-html`: dat laadt ESM via require() en crasht daardoor
// op Vercel al bij het opstarten van de functie.
import { FilterXSS } from 'xss';

export type MailEnv = Record<string, string | undefined>;

type Audience = 'confirmed' | 'waitlist';

type BulkBody = {
  mode: 'bulk';
  eventId: string;
  audience: Audience;
  /** Optioneel: enkel deze bronnen (afc_ticket, tally, tickettailor, ...). Leeg = alle. */
  sources?: string[];
  /** Subset (chunk) van registratie-id's; de server valideert dat ze bij het event horen. */
  registrationIds: string[];
  subject: string;
  html: string;
};

type TestBody = {
  mode: 'test';
  eventId?: string;
  subject: string;
  html: string;
};

type Body = BulkBody | TestBody;

type Recipient = {
  id: string;
  email: string | null;
  naam: string | null;
  voornaam: string | null;
  achternaam: string | null;
  ticket_token: string | null;
};

type EventRow = {
  id: string;
  titel: string;
  event_datum: string | null;
  locatie: string | null;
  start_tijd: string | null;
  ticket_slug: string | null;
};

export type MailResult = { status: number; body: unknown };

const MAX_CHUNK = 50;
const MAX_SUBJECT_LENGTH = 250;
const MAX_HTML_LENGTH = 200_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function firstName(r: Pick<Recipient, 'voornaam' | 'naam'>): string {
  return r.voornaam?.trim() || r.naam?.trim().split(/\s+/)[0] || '';
}

function fullName(r: Pick<Recipient, 'voornaam' | 'achternaam' | 'naam'>): string {
  return (
    r.naam?.trim() ||
    [r.voornaam?.trim(), r.achternaam?.trim()].filter(Boolean).join(' ')
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('nl-BE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Brussels',
  });
}

/** Vervangt {{variabelen}}; waarden worden ge-escaped (ze komen uit publieke inschrijvingen). */
function personalize(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (match, key: string) => {
    const value = vars[key.toLowerCase()];
    return value === undefined ? match : escapeHtml(value);
  });
}

/** Laat enkel door wat de editor zelf kan maken; al de rest verdwijnt. */
const editorFilter = new FilterXSS({
  whiteList: {
    p: ['style'], h2: ['style'], h3: ['style'], a: ['href'],
    br: [], strong: [], b: [], em: [], i: [], u: [], s: [],
    ul: [], ol: [], li: [], blockquote: [], hr: [],
  },
  css: { whiteList: { 'text-align': /^(left|center|right|justify)$/ } },
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'noscript'],
  onTagAttr(_tag, name, value) {
    if (name !== 'href') return undefined; // standaardafhandeling
    // {{ticket_link}} wordt pas later ingevuld, met een adres dat de server zelf maakt.
    if (!/^(https?:\/\/|mailto:|\{\{\s*ticket_link\s*\}\}$)/i.test(value.trim())) return '';
    const href = value.trim().replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `href="${href}"`;
  },
});

function sanitizeEditorHtml(html: string): string {
  return editorFilter.process(html);
}

/** Geeft editor-HTML inline styles mee zodat het er in Outlook/Gmail ook goed uitziet. */
function inlineStyles(html: string): string {
  const add = (tag: string, style: string) =>
    (input: string) =>
      input.replace(new RegExp(`<${tag}(\\s[^>]*)?>`, 'gi'), (_m, attrs = '') => {
        if (/style\s*=/.test(attrs)) {
          return `<${tag}${attrs.replace(/style\s*=\s*"/i, `style="${style}`)}>`;
        }
        return `<${tag} style="${style}"${attrs}>`;
      });
  return [
    add('p', 'margin:0 0 14px;'),
    add('h1', 'margin:0 0 14px;font-size:24px;line-height:1.25;color:#041c3a;'),
    add('h2', 'margin:18px 0 10px;font-size:19px;line-height:1.3;color:#041c3a;'),
    add('h3', 'margin:16px 0 8px;font-size:16px;line-height:1.3;color:#041c3a;'),
    add('ul', 'margin:0 0 14px;padding-left:22px;'),
    add('ol', 'margin:0 0 14px;padding-left:22px;'),
    add('li', 'margin:0 0 4px;'),
    add('a', 'color:#ed6425;text-decoration:underline;'),
    add('blockquote', 'margin:0 0 14px;padding:4px 0 4px 14px;border-left:3px solid #ed6425;color:#475569;'),
    add('hr', 'border:0;border-top:1px solid #e2e8f0;margin:20px 0;'),
    add('img', 'max-width:100%;height:auto;'),
  ].reduce((acc, fn) => fn(acc), html);
}

function wrapTemplate(contentHtml: string, eventTitle: string): string {
  return `<!DOCTYPE html>
<html lang="nl">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f0f2f5;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f2f5;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
        <tr><td style="height:4px;background:#ed6425;line-height:4px;font-size:0;">&nbsp;</td></tr>
        <tr><td style="padding:22px 32px 0;font-family:Arial,Helvetica,sans-serif;">
          <p style="margin:0;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#ed6425;font-weight:bold;">AFC Gent</p>
        </td></tr>
        <tr><td style="padding:16px 32px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#041c3a;">
          ${contentHtml}
        </td></tr>
        <tr><td style="padding:16px 32px;background:#041c3a;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#cbd5e1;">
          ${escapeHtml(eventTitle)} · Academics for Companies Gent
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|li|blockquote|div)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ─── Supabase REST (met gebruikerstoken → RLS blijft gelden) ─────────────────

function supabaseConfig(env: MailEnv) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('Supabase URL/anon key ontbreekt in environment.');
  return { url: url.replace(/\/$/, ''), anon };
}

async function getUser(env: MailEnv, token: string) {
  const { url, anon } = supabaseConfig(env);
  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: anon },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: string; email?: string };
  return user?.id ? user : null;
}

/** null = de databasefunctie ontbreekt (migratie v2.0.4 nog niet uitgevoerd). */
async function isAfcMember(env: MailEnv, token: string): Promise<boolean | null> {
  const { url, anon } = supabaseConfig(env);
  const res = await fetch(`${url}/rest/v1/rpc/is_afc_member`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: anon,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (res.status === 404) return null;
  if (!res.ok) return false;
  return (await res.json()) === true;
}

async function rest<T>(env: MailEnv, token: string, path: string): Promise<T> {
  const { url, anon } = supabaseConfig(env);
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: anon,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    // Details enkel in de serverlog: PostgREST-fouten bevatten tabel- en kolomnamen.
    console.error('[api/mail] database-fout', res.status, await res.text());
    throw new Error('database');
  }
  return (await res.json()) as T;
}

async function fetchEvent(env: MailEnv, token: string, eventId: string) {
  const rows = await rest<EventRow[]>(
    env,
    token,
    `events?select=id,titel,event_datum,locatie,start_tijd,ticket_slug&id=eq.${eventId}&limit=1`,
  );
  return rows[0] ?? null;
}

// ─── Postal HTTP API ─────────────────────────────────────────────────────────

type PostalSendResult = { ok: true } | { ok: false; error: string };

function postalConfig(env: MailEnv) {
  const base = env.POSTAL_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = env.POSTAL_API_KEY?.trim();
  const from = env.POSTAL_FROM?.trim();
  if (!base || !apiKey || !from) return null;
  return { base, apiKey, from, replyTo: env.POSTAL_REPLY_TO?.trim() || undefined };
}

/** Eén bericht, één ontvanger — personalisatie verschilt per persoon. */
async function sendViaPostal(
  config: NonNullable<ReturnType<typeof postalConfig>>,
  message: { to: string; subject: string; html: string; text: string },
): Promise<PostalSendResult> {
  let res: Response;
  try {
    res = await fetch(`${config.base}/api/v1/send/message`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Server-API-Key': config.apiKey,
      },
      body: JSON.stringify({
        to: [message.to],
        from: config.from,
        reply_to: config.replyTo,
        subject: message.subject,
        html_body: message.html,
        plain_body: message.text,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    const cause =
      err instanceof Error
        ? err.cause instanceof Error
          ? err.cause.message
          : err.message
        : 'onbekende fout';
    console.error('[api/mail] Postal niet bereikt', config.base, cause);
    return {
      ok: false,
      error: timedOut
        ? 'Postal reageerde niet binnen 20 seconden.'
        : `Postal is niet bereikbaar (${cause}).`,
    };
  }

  const payload = (await res.json().catch(() => null)) as {
    status?: string;
    data?: { code?: string; message?: string };
  } | null;

  if (!res.ok || payload?.status !== 'success') {
    const detail = payload?.data?.message || payload?.data?.code;
    console.error('[api/mail] Postal weigerde', res.status, payload?.data?.code ?? 'geen code');
    return {
      ok: false,
      error: detail ? `Postal: ${detail}` : `Postal antwoordde met HTTP ${res.status}.`,
    };
  }
  return { ok: true };
}

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function handleMailRequest(
  req: { method?: string; authorization?: string; origin?: string; body: unknown },
  env: MailEnv,
): Promise<MailResult> {
  if (req.method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };

  const token = req.authorization?.startsWith('Bearer ')
    ? req.authorization.slice('Bearer '.length).trim()
    : '';
  if (!token) return { status: 401, body: { error: 'Niet ingelogd.' } };

  try {
    // Eerst wie, dan pas wat: zonder geldige sessie geven we niets prijs over de server.
    const user = await getUser(env, token);
    if (!user) return { status: 401, body: { error: 'Ongeldige of verlopen sessie.' } };
    const member = await isAfcMember(env, token);
    if (member === null) {
      return {
        status: 503,
        body: { error: 'Databasemigratie v2.0.4 is nog niet uitgevoerd; mailen staat uit.' },
      };
    }
    if (!member) return { status: 403, body: { error: 'Je account heeft geen toegang.' } };

    const postal = postalConfig(env);
    if (!postal) {
      return {
        status: 503,
        body: {
          error:
            'Postal niet geconfigureerd. Zet POSTAL_BASE_URL, POSTAL_API_KEY en POSTAL_FROM in .env (lokaal) of in Vercel.',
        },
      };
    }

    let body: Body;
    try {
      body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as Body;
    } catch {
      return { status: 400, body: { error: 'Ongeldige JSON body.' } };
    }

    // Regeleindes weg: een onderwerp is één header.
    const subject =
      typeof body?.subject === 'string' ? body.subject.replace(/[\r\n]+/g, ' ').trim() : '';
    const rawHtml = typeof body?.html === 'string' ? body.html.trim() : '';
    if (!subject || !rawHtml || htmlToText(rawHtml).length === 0) {
      return { status: 400, body: { error: 'Onderwerp en bericht zijn verplicht.' } };
    }
    if (subject.length > MAX_SUBJECT_LENGTH || rawHtml.length > MAX_HTML_LENGTH) {
      return { status: 400, body: { error: 'Onderwerp of bericht is te lang.' } };
    }

    const siteUrl = (env.PUBLIC_SITE_URL || req.origin || '').replace(/\/$/, '');
    const contentHtml = inlineStyles(sanitizeEditorHtml(rawHtml));

    let event: EventRow | null = null;
    if (body.eventId) {
      if (typeof body.eventId !== 'string' || !UUID_RE.test(body.eventId)) {
        return { status: 400, body: { error: 'Ongeldig eventId.' } };
      }
      event = await fetchEvent(env, token, body.eventId);
      if (!event) return { status: 404, body: { error: 'Event niet gevonden.' } };
    }

    const eventVars = {
      event: event?.titel ?? 'AFC-event',
      datum: formatDate(event?.event_datum ?? null),
      locatie: event?.locatie ?? '',
      starttijd: event?.start_tijd?.slice(0, 5) ?? '',
    };

    let recipients: Recipient[];

    if (body.mode === 'test') {
      if (!user.email) return { status: 400, body: { error: 'Je account heeft geen e-mailadres.' } };
      recipients = [
        {
          id: 'test',
          email: user.email,
          naam: 'Voorbeeld Deelnemer',
          voornaam: 'Voorbeeld',
          achternaam: 'Deelnemer',
          ticket_token: null,
        },
      ];
    } else if (body.mode === 'bulk') {
      if (!event) return { status: 400, body: { error: 'eventId is verplicht.' } };
      if (body.audience !== 'confirmed' && body.audience !== 'waitlist') {
        return { status: 400, body: { error: 'Ongeldige doelgroep.' } };
      }
      const ids = (Array.isArray(body.registrationIds) ? body.registrationIds : []).filter(
        (id) => typeof id === 'string' && UUID_RE.test(id),
      );
      if (ids.length === 0) return { status: 400, body: { error: 'Geen ontvangers opgegeven.' } };
      if (ids.length > MAX_CHUNK) {
        return { status: 400, body: { error: `Maximaal ${MAX_CHUNK} ontvangers per request.` } };
      }

      // Server-side opnieuw filteren: id's moeten bij dit event + deze doelgroep horen.
      const params = [
        'select=id,email,naam,voornaam,achternaam,ticket_token,bron',
        `event_id=eq.${event.id}`,
        `id=in.(${ids.join(',')})`,
        'cancelled_at=is.null',
        body.audience === 'waitlist'
          ? 'is_waitlisted=is.true'
          : 'or=(is_waitlisted.is.null,is_waitlisted.is.false)',
      ];
      const sources = (Array.isArray(body.sources) ? body.sources : []).filter(
        (s) => typeof s === 'string' && /^[a-z_]+$/.test(s),
      );
      if (sources.length) params.push(`bron=in.(${sources.join(',')})`);
      recipients = await rest<Recipient[]>(env, token, `registrations?${params.join('&')}`);
    } else {
      return { status: 400, body: { error: 'Onbekende mode.' } };
    }

    const seen = new Set<string>();
    const valid = recipients.filter((r) => {
      const email = r.email?.trim().toLowerCase();
      if (!email || !EMAIL_RE.test(email) || seen.has(email)) return false;
      seen.add(email);
      return true;
    });
    if (valid.length === 0) {
      return { status: 400, body: { error: 'Geen geldige ontvangers gevonden.' } };
    }

    const failures: { email: string; error: string }[] = [];
    let sent = 0;

    for (const r of valid) {
      const vars: Record<string, string> = {
        ...eventVars,
        voornaam: firstName(r) || 'deelnemer',
        naam: fullName(r) || 'deelnemer',
        email: r.email!.trim(),
        ticket_link:
          r.ticket_token && event?.ticket_slug && siteUrl
            ? `${siteUrl}/ticket/${event.ticket_slug}/${encodeURIComponent(r.ticket_token)}`
            : '',
      };
      const result = await sendViaPostal(postal, {
        to: r.email!.trim(),
        subject:
          (body.mode === 'test' ? '[TEST] ' : '') +
          htmlToText(personalize(escapeHtml(subject), vars)),
        html: wrapTemplate(personalize(contentHtml, vars), eventVars.event),
        text: htmlToText(personalize(contentHtml, vars)),
      });
      if (result.ok) sent += 1;
      else failures.push({ email: r.email!, error: result.error });
    }

    return {
      status: 200,
      body: { sent, failed: failures.length, failures, total: valid.length },
    };
  } catch (err: unknown) {
    console.error('[api/mail]', err instanceof Error ? err.message : err);
    return { status: 500, body: { error: 'Mailen mislukt door een serverfout. Probeer opnieuw.' } };
  }
}

// ─── Vercel entrypoint ───────────────────────────────────────────────────────

type ReqLike = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};

type ResLike = {
  status: (code: number) => ResLike;
  json: (body: unknown) => void;
};

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function handler(req: ReqLike, res: ResLike) {
  const result = await handleMailRequest(
    {
      method: req.method,
      authorization: firstHeader(req.headers.authorization),
      origin: firstHeader(req.headers.origin),
      body: req.body,
    },
    process.env,
  );
  return res.status(result.status).json(result.body);
}
