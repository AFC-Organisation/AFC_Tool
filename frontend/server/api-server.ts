/**
 * Zelf-gehoste variant van de Vercel-functies onder /api (bv. achter Apache).
 *
 * Draait dezelfde handlers als Vercel: api/mail.ts en api/tickettailor/events.ts.
 * Vereist Node 22.18+ (TypeScript wordt rechtstreeks uitgevoerd, geen build nodig).
 *
 *   node --env-file=.env server/api-server.ts
 *
 * Luistert standaard enkel op 127.0.0.1:3001; Apache stuurt /api/ door
 * (zie DEPLOY_UBUNTU_APACHE.md). Poort/host aanpasbaar via API_PORT / API_HOST.
 */
import http from 'node:http';
import mailHandler from '../api/mail.ts';
import ticketTailorEventsHandler from '../api/tickettailor/events.ts';

type Handler = (
  req: { method?: string; headers: http.IncomingHttpHeaders; body?: unknown },
  res: { status: (code: number) => unknown; json: (body: unknown) => void },
) => unknown;

const ROUTES: Record<string, Handler> = {
  '/api/mail': mailHandler as Handler,
  '/api/tickettailor/events': ticketTailorEventsHandler as Handler,
};

const MAX_BODY_BYTES = 2 * 1024 * 1024; // mailtekst + max. 50 ontvanger-id's past ruim
const PORT = Number(process.env.API_PORT) || 3001;
const HOST = process.env.API_HOST || '127.0.0.1';

function send(res: http.ServerResponse, status: number, body: unknown) {
  if (res.headersSent) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error('too_large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\/+$/, '');
  const handler = ROUTES[path];
  if (!handler) return send(res, 404, { error: 'Niet gevonden.' });

  let body: string | undefined;
  try {
    body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
  } catch {
    return send(res, 413, { error: 'Verzoek is te groot.' });
  }

  let status = 200;
  try {
    await handler(
      { method: req.method, headers: req.headers, body },
      {
        status(code: number) {
          status = code;
          return this;
        },
        json(payload: unknown) {
          send(res, status, payload);
        },
      },
    );
    if (!res.headersSent) send(res, 500, { error: 'Geen antwoord van de handler.' });
  } catch (err) {
    console.error(`[api] ${req.method} ${path} faalde:`, err);
    send(res, 500, { error: 'Interne fout.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[api] luistert op http://${HOST}:${PORT} (${Object.keys(ROUTES).join(', ')})`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
