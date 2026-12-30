import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { prepareZXingModule, Scanner } from '@yudiel/react-qr-scanner';
import zxingWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { AlertTriangle, CheckCircle2, QrCode, XCircle } from 'lucide-react';
import { foodLabel } from '@/lib/food';
import { checkInByPayload } from '@/hooks/useTicketing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { Event } from '@/types/event';

// Standaard haalt de scanner zijn WebAssembly op bij een externe CDN (jsDelivr).
// Code op een adminpagina serveren we zelf; de CSP blokkeert de CDN.
prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith('.wasm') ? zxingWasmUrl : prefix + path,
  },
});

type ScanResult = {
  kind: 'ok' | 'repeat' | 'error';
  title: string;
  detail: string;
};

export function CheckinScanner({ events }: { events: Event[] }) {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [manual, setManual] = useState('');
  const [eventId, setEventId] = useState('all');
  const busy = useRef(false);

  const submit = useCallback(
    async (body: { payload?: string; email?: string }) => {
      if (busy.current) return;
      busy.current = true;
      setPaused(true);

      try {
        const payload = await checkInByPayload({
          ...body,
          ...(eventId !== 'all' ? { eventId } : {}),
        });

        if (payload.alreadyCheckedIn) {
          setResult({
            kind: 'repeat',
            title: payload.name,
            detail: 'Dit ticket is eerder al gescand.',
          });
        } else {
          setResult({
            kind: 'ok',
            title: payload.name,
            detail: payload.foodPreference
              ? `Eten: ${foodLabel(payload.foodPreference)}`
              : 'Check-in geregistreerd.',
          });
        }
      } catch (err: unknown) {
        setResult({
          kind: 'error',
          title: 'Niet herkend',
          detail: err instanceof Error ? err.message : 'Check-in mislukt.',
        });
      } finally {
        window.setTimeout(() => {
          setResult(null);
          setPaused(false);
          busy.current = false;
        }, 2400);
      }
    },
    [eventId],
  );

  function submitManual() {
    const value = manual.trim();
    if (!value) return;
    if (value.includes('@')) {
      void submit({ email: value });
    } else {
      void submit({ payload: value });
    }
  }

  if (!mounted) {
    return (
      <div className="rounded-xl border border-slate-200/80 bg-white px-6 py-16 text-center text-sm text-slate-400 shadow-2xs">
        Camera wordt geladen…
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
      {/* Camera-paneel */}
      <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-[#041c3a]">QR-scanner</h2>
          </div>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
              paused
                ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70'
                : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                paused ? 'bg-amber-500' : 'bg-emerald-500',
              )}
            />
            {paused ? 'Verwerken…' : 'Actief'}
          </span>
        </header>
        <div className="bg-[#041c3a]">
          <Scanner
            paused={paused}
            formats={['qr_code']}
            sound
            onScan={(codes) => {
              const payload = codes[0]?.rawValue;
              if (payload) void submit({ payload });
            }}
            classNames={{ container: 'min-h-[360px]' }}
          />
        </div>
      </section>

      {/* Status + Handmatige check-in */}
      <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
        <header className="border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#041c3a]">Check-in</h2>
        </header>

        <div className="space-y-5 p-5">
          {result ? (
            <div
              className={cn(
                'flex items-start gap-3 rounded-lg border px-4 py-4',
                result.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                  : result.kind === 'repeat'
                    ? 'border-amber-200 bg-amber-50/80 text-amber-950'
                    : 'border-red-200 bg-red-50/80 text-red-950',
              )}
            >
              {result.kind === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              ) : result.kind === 'repeat' ? (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              ) : (
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#041c3a]">{result.title}</p>
                <p className="mt-0.5 text-xs text-slate-600">{result.detail}</p>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200/70 bg-slate-50/60 px-4 py-3.5 text-xs text-slate-500">
              Richt de camera op een QR-ticket of zoek hieronder handmatig op e-mailadres of ticketcode.
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="scanner-event" className="text-xs text-slate-600">
              Event-filter
            </Label>
            <Select value={eventId} onValueChange={setEventId}>
              <SelectTrigger
                id="scanner-event"
                className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="all">Alle ticket-events</SelectItem>
                {events.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.titel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <Label htmlFor="scanner-manual" className="text-xs text-slate-600">
              Handmatige check-in
            </Label>
            <Input
              id="scanner-manual"
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitManual();
                }
              }}
              placeholder="E-mailadres of ticket-URL"
              className="h-9 border-slate-200 text-sm text-[#041c3a] focus-visible:border-[#041c3a]/40 focus-visible:ring-[#041c3a]/10"
            />
            <Button
              type="button"
              disabled={!manual.trim() || paused}
              className="h-9 w-full bg-[#ed6425] text-white hover:bg-[#d5571f]"
              onClick={submitManual}
            >
              Check-in registreren
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
