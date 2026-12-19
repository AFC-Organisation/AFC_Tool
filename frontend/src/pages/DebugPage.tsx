import { useCallback, useState } from 'react';
import { Bug, CheckCircle2, Loader2, Play, XCircle } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type CheckStatus = 'idle' | 'running' | 'ok' | 'fail';

type CheckResult = {
  id: string;
  group: string;
  label: string;
  hint: string;
  status: CheckStatus;
  detail: string;
  ms: number | null;
};

type CheckDef = Omit<CheckResult, 'status' | 'detail' | 'ms'> & {
  run: () => Promise<string>;
};

function supabaseHost(): string {
  try {
    return new URL(import.meta.env.VITE_SUPABASE_URL as string).host;
  } catch {
    return 'onbekend';
  }
}

async function sessionToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message);
  const token = data.session?.access_token;
  if (!token) throw new Error('Geen actieve sessie.');
  return token;
}

const CHECKS: CheckDef[] = [
  {
    id: 'session',
    group: 'Sessie',
    label: 'Huidige User',
    hint: 'User UPN Check',
    run: async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw new Error(error.message);
      if (!data.user?.email) throw new Error('Sessie zonder e-mailadres.');
      return data.user.email;
    },
  },
  {
    id: 'supabase',
    group: 'Database',
    label: 'Database (Supabase) Connection',
    hint: 'Database SELECT-statement (from academic_years select name where is_huidig = true)',
    run: async () => {
      const { data, error } = await supabase
        .from('academic_years')
        .select('naam')
        .eq('is_huidig', true)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data?.naam) throw new Error('Geen huidig academiejaar gevonden.');
      return `${data.naam} · ${supabaseHost()}`;
    },
  },
  {
    id: 'events',
    group: 'Database',
    label: 'Lees Events',
    hint: 'Database SELECT + LENGTH (from events select id, website_visible, website_banner_path)',
    run: async () => {
      const { data: year, error: yearError } = await supabase
        .from('academic_years')
        .select('id')
        .eq('is_huidig', true)
        .maybeSingle();
      if (yearError) throw new Error(yearError.message);
      if (!year) throw new Error('Geen huidig academiejaar.');
      const { data, error, count } = await supabase
        .from('events')
        .select('id, website_visible, website_banner_path', { count: 'exact' })
        .eq('academic_year_id', year.id)
        .is('deleted_at', null);
      if (error) throw new Error(error.message);
      const visible = (data ?? []).filter((row) => row.website_visible).length;
      const banners = (data ?? []).filter((row) => row.website_banner_path).length;
      return `${count ?? 0} events, ${visible} op de website, ${banners} met banner`;
    },
  },
  {
    id: 'mail',
    group: 'Mailing',
    label: 'E-mail via Postal SMTP API',
    hint: 'Call Postal API op <POSTAL_BASE_URL>/api/mail aan met zonder brol/inhoud, POSTAL_BASE_URL in env. var.',
    run: async () => {
      const token = await sessionToken();
      const started = performance.now();
      const res = await fetch('/api/mail', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'test', subject: '', html: '' }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      const ms = Math.round(performance.now() - started);
      if (res.status === 503) {
        throw new Error(payload.error || 'Postal is niet geconfigureerd op deze server.');
      }
      if (res.status === 401) {
        throw new Error(payload.error || 'Sessie geweigerd door /api/mail.');
      }
      if (res.status !== 400) {
        throw new Error(payload.error || `Onverwacht antwoord ${res.status} na ${ms} ms.`);
      }
      return `Functie bereikbaar, Postal geconfigureerd (${payload.error || 'validatie'}, ${ms} ms)`;
    },
  },
  {
    id: 'ticketing',
    group: 'Ticketing',
    label: 'Publieke ticketstatus',
    hint: 'Query of er een event met ticketing, zo ja, call get_event_ticket_status.',
    run: async () => {
      const { data, error } = await supabase
        .from('events')
        .select('titel, ticket_slug')
        .eq('ticket_enabled', true)
        .not('ticket_slug', 'is', null)
        .is('deleted_at', null)
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data?.ticket_slug) return 'Geen event met ticketing om te testen.';
      const status = await supabase.rpc('get_event_ticket_status', {
        p_event_slug: data.ticket_slug,
      });
      if (status.error) throw new Error(status.error.message);
      if (!status.data) throw new Error(`Geen status voor ${data.titel}.`);
      return `${data.titel}: status opgehaald`;
    },
  },
  {
    id: 'storage',
    group: 'Opslag',
    label: 'Banner-bucket',
    hint: 'Supabase Storage Bucket Images Query, check of er banners in staan/readable zijn.',
    run: async () => {
      const { data, error } = await supabase.storage.from('ticket-images').list('banners', {
        limit: 1,
      });
      if (error) throw new Error(error.message);
      return data && data.length > 0 ? 'Bucket leesbaar, er staan banners in.' : 'Bucket leesbaar, nog geen bannermap of nog leeg.';
    },
  },
  {
    id: 'wall',
    group: 'Website',
    label: 'E/W/P Frontend Embed Pages',
    hint: 'get_website_wall remote procedure call voor events/workshops/projects',
    run: async () => {
      const kinds = ['event', 'workshop', 'project'] as const;
      const parts: string[] = [];
      for (const kind of kinds) {
        const { data, error } = await supabase.rpc('get_website_wall', { p_type: kind });
        if (error) throw new Error(error.message);
        const rows = Array.isArray(data) ? data : [];
        parts.push(`${kind}: ${rows.length}`);
      }
      return parts.join(' · ');
    },
  },
  {
    id: 'embeds',
    group: 'Website',
    label: 'Embed-pagina’s',
    hint: 'Website frontend events/workshops/projects: HTTP-status code?',
    run: async () => {
      const paths = ['/embed/events', '/embed/workshops', '/embed/projects'];
      for (const path of paths) {
        const res = await fetch(path);
        if (!res.ok) throw new Error(`${path} gaf HTTP ${res.status}.`);
      }
      return 'Alle drie de embed-routes antwoorden.';
    },
  },
];

function initialResults(): CheckResult[] {
  return CHECKS.map((check) => ({
    id: check.id,
    group: check.group,
    label: check.label,
    hint: check.hint,
    status: 'idle',
    detail: '',
    ms: null,
  }));
}

export default function DebugPage() {
  const [results, setResults] = useState<CheckResult[]>(initialResults);
  const [running, setRunning] = useState(false);

  const runAll = useCallback(async () => {
    setRunning(true);
    setResults(initialResults().map((row) => ({ ...row, status: 'running' })));

    for (const check of CHECKS) {
      const started = performance.now();
      try {
        const detail = await check.run();
        const ms = Math.round(performance.now() - started);
        setResults((prev) =>
          prev.map((row) => (row.id === check.id ? { ...row, status: 'ok', detail, ms } : row)),
        );
      } catch (err) {
        const ms = Math.round(performance.now() - started);
        const detail = err instanceof Error ? err.message : 'Test mislukt';
        setResults((prev) =>
          prev.map((row) => (row.id === check.id ? { ...row, status: 'fail', detail, ms } : row)),
        );
      }
    }

    setRunning(false);
  }, []);

  const passed = results.filter((row) => row.status === 'ok').length;
  const failed = results.filter((row) => row.status === 'fail').length;

  return (
    <AppLayout
      title="Debug"
      subtitle="Hier kun je de basisverbindingen van de tool testen, zonder mails te versturen of data te wijzigen."
      actions={
        <Button
          type="button"
          className="h-8 bg-[#ed6425] text-white hover:bg-[#d5571f]"
          disabled={running}
          onClick={() => void runAll()}
        >
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          Tests uitvoeren
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Tests</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[#041c3a]">{results.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Geslaagd</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[#041c3a]">{passed}</p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Mislukt</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[#041c3a]">{failed}</p>
          </div>
        </div>

        <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <Bug className="h-4 w-4 text-[#ed6425]" />
            <h2 className="text-sm font-bold text-[#041c3a]">Controles</h2>
          </div>
          <ul className="divide-y divide-slate-100">
            {results.map((row) => (
              <li key={row.id} className="flex items-start gap-3 px-4 py-3.5">
                <StatusIcon status={row.status} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <p className="text-sm font-semibold text-[#041c3a]">{row.label}</p>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      {row.group}
                    </span>
                    {row.ms !== null && (
                      <span className="text-[11px] tabular-nums text-slate-400">{row.ms} ms</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{row.hint}</p>
                  {row.detail && (
                    <p
                      className={cn(
                        'mt-1 text-xs',
                        row.status === 'fail' ? 'text-amber-900' : 'text-slate-600',
                      )}
                    >
                      {row.detail}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AppLayout>
  );
}

function StatusIcon({ status }: { status: CheckStatus }) {
  if (status === 'running') {
    return <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-slate-400" />;
  }
  if (status === 'ok') {
    return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />;
  }
  if (status === 'fail') {
    return <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />;
  }
  return <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-300" />;
}
