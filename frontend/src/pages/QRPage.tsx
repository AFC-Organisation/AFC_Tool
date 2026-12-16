import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTicketTailorEvents } from "@/hooks/useTicketTailorEvents";
import { useOpenFeedbackForms } from "@/hooks/useFeedbackForms";
import { feedbackPublicUrl } from "@/lib/feedback";
import { useUpcomingTicketEvents } from "@/hooks/useTicketing";
import { isEventAcceptingRegistrations, ticketPublicUrl } from "@/lib/ticketing";
import type { Event as AfcEvent } from "@/types/event";
import { formatDateTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { PREVIEW_SIZE, SAMPLE_DATA, contrastRatio, isLight, normalizeHex } from "@/lib/qr/brand";
import { exportQr, type ExportExt } from "@/lib/qr/exportQr";
import { createStyledQr, prepareScan, resolvedEc, toDrawSettings } from "@/lib/qr/options";
import {
  readPayload,
  ticketTailorEventLink,
  type Kind,
  type PayloadFields,
} from "@/lib/qr/payload";
import {
  DEFAULT_APPEARANCE,
  EC_OPTIONS,
  EXPORT_SIZES,
  PRESETS,
  STYLE_OPTIONS,
  loadSettings,
  saveSettings,
} from "@/lib/qr/settings";
import type { Appearance, QrDrawSettings } from "@/lib/qr/types";
import { levelName } from "@/lib/qr/capacity";
import { logoSizeName, scanSentence, verifyCode } from "@/lib/qr/verify";
import type { TicketTailorEvent } from "@/types/tickettailor";

const EMPTY_FIELDS: PayloadFields = {
  url: "",
  phone: "",
  email: "",
  emailSubject: "",
  emailBody: "",
  ticketTailorEventId: "",
  ticketEventId: "",
  feedbackFormId: "",
};

const KINDS: { id: Kind; label: string }[] = [
  { id: "url", label: "Link" },
  { id: "phone", label: "Telefoon" },
  { id: "email", label: "E-mail" },
  { id: "ticketing", label: "Ticketing" },
  { id: "feedback", label: "Feedback" },
];

/** Verouderd: apart en minder opvallend getoond. */
const LEGACY_KINDS: { id: Kind; label: string }[] = [
  { id: "tickettailor", label: "[OUD] TicketTailor" },
];

const EXPORT_FORMATS: ExportExt[] = ["png", "jpg", "webp", "svg", "pdf"];

type Tone = "ok" | "warn" | "muted" | "hint" | "error";

type ScanUi = {
  key: string;
  phase: "idle" | "ok" | "fail";
  notes: string[];
  redrew: boolean;
  settings: QrDrawSettings | null;
};

const inputClass =
  "border-slate-200 text-sm text-[#041c3a] focus-visible:border-[#041c3a]/40 focus-visible:ring-[#041c3a]/10";

function toneClass(tone: Tone) {
  if (tone === "ok") return "text-emerald-700";
  if (tone === "error") return "text-red-600";
  if (tone === "warn") return "text-amber-700";
  return "text-slate-500";
}

function contrastStatus(fg: string, bg: string): { text: string; tone: Tone } {
  const ratio = contrastRatio(fg, bg);
  if (ratio < 3) {
    return { text: "Contrast te laag — mogelijk moeilijk scanbaar.", tone: "warn" };
  }
  if (ratio < 4.5) {
    return {
      text: "Contrast is krap — test eerst met een smartphone voor drukwerk.",
      tone: "warn",
    };
  }
  return { text: "Contrast is goed scanbaar.", tone: "ok" };
}

function HexColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const shown = focused ? draft : value;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <Label className="text-xs text-slate-600">{label}</Label>
      <div className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 transition-shadow focus-within:border-[#041c3a]/40 focus-within:ring-2 focus-within:ring-[#041c3a]/10">
        <input
          aria-label={label}
          type="color"
          value={value}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="h-5 w-5 shrink-0 cursor-pointer rounded border border-slate-200 bg-transparent p-0"
        />
        <input
          aria-label={value}
          value={shown}
          spellCheck={false}
          onFocus={() => {
            setDraft(value);
            setFocused(true);
          }}
          onChange={(event) => {
            const next = event.target.value.toUpperCase();
            setDraft(next);
            const hex = normalizeHex(next);
            if (hex) onChange(hex);
          }}
          onBlur={() => {
            const hex = normalizeHex(draft);
            if (hex) onChange(hex);
            setFocused(false);
          }}
          className="w-full bg-transparent font-mono text-xs text-[#041c3a] outline-none"
        />
      </div>
    </div>
  );
}

const EVENT_TYPE_LABEL: Record<string, string> = {
  event: "Event",
  workshop: "Workshop",
  project: "Project",
};

function formatTicketEventLabel(event: AfcEvent) {
  const date = event.event_datum
    ? new Intl.DateTimeFormat("nl-BE", { day: "numeric", month: "short", year: "numeric" }).format(
        new Date(`${event.event_datum}T12:00:00`),
      )
    : "datum nog niet gekend";
  const type = EVENT_TYPE_LABEL[event.type as string] ?? "";
  const status = isEventAcceptingRegistrations(event) ? "" : " · gesloten";
  return `${event.titel} · ${type ? `${type}, ` : ""}${date}${status}`;
}

function formatTtOptionLabel(event: TicketTailorEvent) {
  const date = event.start?.date
    ? new Intl.DateTimeFormat("nl-BE", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(event.start.iso || `${event.start.date}T12:00:00`))
    : null;
  return date ? `${event.name} · ${date}` : event.name;
}

export default function QRPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [initialFeedbackParam] = useState(() => searchParams.get("feedback") ?? "");

  const [kind, setKind] = useState<Kind>(() =>
    initialFeedbackParam ? "feedback" : (loadSettings()?.kind ?? "url"),
  );
  const [fields, setFields] = useState<PayloadFields>(() =>
    initialFeedbackParam ? { ...EMPTY_FIELDS, feedbackFormId: initialFeedbackParam } : EMPTY_FIELDS,
  );
  const [appearance, setAppearance] = useState<Appearance>(
    () => loadSettings()?.appearance ?? DEFAULT_APPEARANCE,
  );
  const [scan, setScan] = useState<ScanUi>({
    key: "",
    phase: "idle",
    notes: [],
    redrew: false,
    settings: null,
  });
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportStatus, setExportStatus] = useState<{ tone: Tone; text: string } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const ttEnabled = kind === "tickettailor";
  const {
    events: ttEvents,
    loading: ttLoading,
    error: ttError,
    refetch: refetchTt,
  } = useTicketTailorEvents(ttEnabled);

  const tkEnabled = kind === "ticketing";
  const {
    events: ticketEvents,
    loading: tkLoading,
    error: tkError,
    refetch: refetchTk,
  } = useUpcomingTicketEvents(tkEnabled);

  const fbEnabled = kind === "feedback";
  const {
    forms: openFeedbackForms,
    loading: fbLoading,
    error: fbError,
    refetch: refetchFb,
  } = useOpenFeedbackForms(fbEnabled);

  // URL-parameter ?feedback=<id> eenmalig opruimen zodra geladen
  useEffect(() => {
    if (!searchParams.get("feedback")) return;
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const publishedTtEvents = useMemo(
    () => ttEvents.filter((event) => event.status === "published"),
    [ttEvents],
  );

  // Effectieve velden: synchroniseer afgeleide URL's voor Ticketing / Feedback / TicketTailor zonder extra renders
  const effectiveFields = useMemo<PayloadFields>(() => {
    if (kind === "ticketing") {
      const ev = ticketEvents.find((e) => e.id === fields.ticketEventId);
      if (!ev || !ev.ticket_slug) {
        return tkLoading ? fields : { ...fields, ticketEventId: "", url: "" };
      }
      return { ...fields, url: ticketPublicUrl(ev.ticket_slug) };
    }
    if (kind === "feedback") {
      const form = openFeedbackForms.find((f) => f.id === fields.feedbackFormId);
      if (!form) {
        return fbLoading ? fields : { ...fields, feedbackFormId: "", url: "" };
      }
      return { ...fields, url: feedbackPublicUrl(form.slug) };
    }
    if (kind === "tickettailor") {
      const ev = publishedTtEvents.find((e) => e.id === fields.ticketTailorEventId);
      if (!ev) {
        return ttLoading ? fields : { ...fields, ticketTailorEventId: "", url: "" };
      }
      return { ...fields, url: ticketTailorEventLink(ev) ?? "" };
    }
    return fields;
  }, [
    kind,
    fields,
    ticketEvents,
    tkLoading,
    openFeedbackForms,
    fbLoading,
    publishedTtEvents,
    ttLoading,
  ]);

  useEffect(() => {
    const id = "afc-josefin-sans";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Josefin+Sans:wght@700&display=swap";
    document.head.appendChild(link);
  }, []);

  useEffect(() => {
    saveSettings(kind, appearance);
  }, [kind, appearance]);

  const derived = useMemo(() => {
    const payload = readPayload(kind, effectiveFields);
    const report = payload.ok ? prepareScan(payload.value, appearance) : null;
    const lengthBlocked = report?.blocked === "length";
    const previewData = payload.ok && !lengthBlocked ? payload.value : SAMPLE_DATA;
    const previewSettings =
      payload.ok && report?.settings && !lengthBlocked ? report.settings : toDrawSettings(appearance);
    return { payload, report, lengthBlocked, previewData, previewSettings };
  }, [kind, effectiveFields, appearance]);

  const inputKey = useMemo(
    () => JSON.stringify({ kind, effectiveFields, appearance }),
    [kind, effectiveFields, appearance],
  );

  const scanMatches = scan.key === inputKey;
  const exportSettings = scanMatches && scan.phase === "ok" ? scan.settings : null;
  const drawSettings =
    scanMatches && scan.phase === "ok" && scan.redrew && scan.settings
      ? scan.settings
      : derived.previewSettings;

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    frame.replaceChildren();
    try {
      createStyledQr(PREVIEW_SIZE, derived.previewData, drawSettings).append(frame);
    } catch {
      frame.replaceChildren();
    }
  }, [derived.previewData, drawSettings]);

  useEffect(() => {
    const report = derived.report;
    if (!derived.payload.ok || !report || report.blocked || !report.settings) {
      return;
    }
    const data = derived.payload.value;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void verifyCode(data, report, () => cancelled).then((result) => {
        if (cancelled || !result) return;
        if (result.ok) {
          setScan({
            key: inputKey,
            phase: "ok",
            notes: result.notes,
            redrew: result.redrew,
            settings: result.settings,
          });
          return;
        }
        setScan({
          key: inputKey,
          phase: "fail",
          notes: result.notes,
          redrew: false,
          settings: null,
        });
      });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [derived, inputKey]);

  const activePayload =
    derived.payload.ok && derived.report && !derived.report.blocked ? derived.payload.value : "";
  const canExport = Boolean(activePayload && exportSettings && !exporting);
  const showSample = !derived.payload.ok || derived.lengthBlocked;
  const awaitingScan =
    derived.payload.ok && derived.report?.blocked === null && !scanMatches;

  const activeLevel =
    (scanMatches && scan.phase === "ok" && scan.settings
      ? scan.settings.ec
      : derived.report?.settings?.ec) ?? resolvedEc(appearance);
  const shownLogo = derived.report?.settings?.logoSize ?? appearance.logoSize;
  const logoLimited = Boolean(
    derived.report?.settings?.logo && shownLogo + 0.008 < appearance.logoSize,
  );
  const contrast = contrastStatus(appearance.fg, appearance.bg);

  let scanText = "";
  let scanTone: Tone = "muted";
  if (derived.lengthBlocked) {
    scanText = "Deze inhoud is te lang voor een QR-code. Maak ze korter.";
    scanTone = "warn";
  } else if (derived.report?.blocked === "contrast") {
    scanText = scanSentence(derived.report);
    scanTone = "warn";
  } else if (awaitingScan) {
    scanText = "Scanbaarheid controleren…";
    scanTone = "muted";
  } else if (scanMatches && scan.phase === "ok" && derived.report && derived.report.blocked !== "length") {
    scanText = scanSentence(derived.report, scan.notes);
    const notes = derived.report.blocked === null ? derived.report.notes : [];
    scanTone = notes.length || scan.notes.length ? "warn" : "ok";
  } else if (scanMatches && scan.phase === "fail" && derived.report && derived.report.blocked !== "length") {
    scanText = scanSentence({ ...derived.report, blocked: "unreadable" }, scan.notes);
    scanTone = "warn";
  }

  const fieldMessage = derived.payload.ok ? derived.payload.hint : derived.payload.message;
  const fieldTone: Tone = derived.payload.ok ? "ok" : derived.payload.empty ? "hint" : "error";

  const isDefaultAppearance =
    appearance.fg === DEFAULT_APPEARANCE.fg &&
    appearance.bg === DEFAULT_APPEARANCE.bg &&
    appearance.style === DEFAULT_APPEARANCE.style &&
    appearance.gradient === DEFAULT_APPEARANCE.gradient &&
    appearance.accentEyes === DEFAULT_APPEARANCE.accentEyes &&
    appearance.logo === DEFAULT_APPEARANCE.logo &&
    appearance.logoSize === DEFAULT_APPEARANCE.logoSize &&
    appearance.quiet === DEFAULT_APPEARANCE.quiet &&
    appearance.ec === DEFAULT_APPEARANCE.ec;

  function patchAppearance(patch: Partial<Appearance>) {
    setAppearance((current) => ({ ...current, ...patch }));
  }

  function patchFields(patch: Partial<PayloadFields>) {
    setFields((current) => ({ ...current, ...patch }));
  }

  function onSelectTicketEvent(eventId: string) {
    const event = ticketEvents.find((item) => item.id === eventId);
    if (!event || !event.ticket_slug) {
      patchFields({ ticketEventId: "", url: "" });
      return;
    }
    patchFields({ ticketEventId: event.id, url: ticketPublicUrl(event.ticket_slug) });
    if (!appearance.caption.trim()) {
      patchAppearance({ caption: event.titel.slice(0, 60) });
    }
  }

  function onSelectFeedbackForm(formId: string) {
    const form = openFeedbackForms.find((item) => item.id === formId);
    if (!form) {
      patchFields({ feedbackFormId: "", url: "" });
      return;
    }
    patchFields({ feedbackFormId: form.id, url: feedbackPublicUrl(form.slug) });
    if (!appearance.caption.trim()) {
      patchAppearance({ caption: form.titel.slice(0, 60) });
    }
  }

  function onSelectTicketTailorEvent(eventId: string) {
    const event = publishedTtEvents.find((item) => item.id === eventId);
    if (!event) {
      patchFields({ ticketTailorEventId: "", url: "" });
      return;
    }
    const link = ticketTailorEventLink(event);
    patchFields({
      ticketTailorEventId: event.id,
      url: link ?? "",
    });
    if (!appearance.caption.trim()) {
      patchAppearance({ caption: event.name.slice(0, 60) });
    }
  }

  async function onExport(ext: ExportExt) {
    if (!activePayload || !exportSettings || exporting) return;
    setExporting(true);
    setExportStatus({ tone: "muted", text: `Bezig met exporteren (${ext.toUpperCase()})…` });
    try {
      await exportQr(ext, kind, activePayload, exportSettings);
      setExportStatus({ tone: "ok", text: `${ext.toUpperCase()}-bestand gedownload.` });
    } catch {
      setExportStatus({
        tone: "warn",
        text: "Exporteren mislukt. Probeer een kortere tekst of een hoger contrast.",
      });
    } finally {
      setExporting(false);
    }
  }

  async function onCopy() {
    if (!activePayload || exporting) return;
    try {
      await navigator.clipboard.writeText(activePayload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
      setExportStatus({ tone: "ok", text: "Inhoud gekopieerd naar klembord." });
    } catch {
      setExportStatus({
        tone: "warn",
        text: "Kopiëren lukt niet in deze browser. Selecteer de tekst handmatig.",
      });
    }
  }

  return (
    <AppLayout
      title="QR Generator"
      subtitle="Hier kun je QR-codes maken (die automatisch redirecten naar enkele zaken die geïmplementeerd zijn in de tool)."
      actions={
        <div className="flex items-center gap-2 print:hidden">
          <Button
            type="button"
            variant="outline"
            className="h-8 border-slate-200 text-[#041c3a]"
            disabled={!canExport}
            onClick={() => window.print()}
          >
            <Printer className="h-3.5 w-3.5 text-slate-400" />
            Afdrukken
          </Button>
          <Button
            type="button"
            className="h-8 bg-[#ed6425] text-white hover:bg-[#d5571f]"
            disabled={!canExport}
            onClick={() => void onExport("png")}
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Download PNG
          </Button>
        </div>
      }
    >
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px] print:block">
        {/* ── Linkerkolom: Inhoud + Uiterlijk ── */}
        <div className="min-w-0 space-y-5 print:hidden">
          {/* Inhoud */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#041c3a]">Inhoud</h2>
              <div className="flex items-center gap-1">
                {LEGACY_KINDS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={kind === item.id}
                    onClick={() => setKind(item.id)}
                    className={cn(
                      "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                      kind === item.id
                        ? "bg-slate-200 text-slate-700"
                        : "text-slate-400 hover:bg-slate-100 hover:text-slate-600",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </header>

            <div className="space-y-4 p-5">
              {/* Type selector */}
              <div
                role="group"
                aria-label="Type QR-code"
                className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100/90 p-1 sm:grid-cols-5"
              >
                {KINDS.map((item) => {
                  const selected = kind === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setKind(item.id)}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 text-xs transition-all",
                        selected
                          ? "bg-white font-semibold text-[#041c3a] shadow-2xs ring-1 ring-slate-200/70"
                          : "font-medium text-slate-500 hover:text-[#041c3a]",
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {kind === "url" && (
                <div className="space-y-1.5">
                  <Label htmlFor="qr-url" className="text-xs text-slate-600">
                    Link
                  </Label>
                  <Input
                    id="qr-url"
                    value={fields.url}
                    placeholder="https://www.afcgent.be"
                    onChange={(event) => patchFields({ url: event.target.value })}
                    className={cn(inputClass, "h-9")}
                  />
                  {fieldMessage && (
                    <p className={cn("text-xs", toneClass(fieldTone))}>{fieldMessage}</p>
                  )}
                </div>
              )}

              {kind === "phone" && (
                <div className="space-y-1.5">
                  <Label htmlFor="qr-phone" className="text-xs text-slate-600">
                    Telefoonnummer
                  </Label>
                  <Input
                    id="qr-phone"
                    type="tel"
                    value={fields.phone}
                    placeholder="0470 12 34 56"
                    onChange={(event) => patchFields({ phone: event.target.value })}
                    className={cn(inputClass, "h-9")}
                  />
                  <p className="text-xs text-slate-400">
                    Begint het nummer met 0, dan wordt het automatisch aangevuld met +32.
                  </p>
                  {fieldMessage && (
                    <p className={cn("text-xs", toneClass(fieldTone))}>{fieldMessage}</p>
                  )}
                </div>
              )}

              {kind === "email" && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="qr-email" className="text-xs text-slate-600">
                      E-mailadres
                    </Label>
                    <Input
                      id="qr-email"
                      type="email"
                      value={fields.email}
                      placeholder="naam@afcgent.be"
                      onChange={(event) => patchFields({ email: event.target.value })}
                      className={cn(inputClass, "h-9")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="qr-subject" className="text-xs text-slate-600">
                      Onderwerp <span className="font-normal text-slate-400">(optioneel)</span>
                    </Label>
                    <Input
                      id="qr-subject"
                      value={fields.emailSubject}
                      onChange={(event) => patchFields({ emailSubject: event.target.value })}
                      className={cn(inputClass, "h-9")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="qr-body" className="text-xs text-slate-600">
                      Bericht <span className="font-normal text-slate-400">(optioneel)</span>
                    </Label>
                    <Textarea
                      id="qr-body"
                      value={fields.emailBody}
                      rows={3}
                      onChange={(event) => patchFields({ emailBody: event.target.value })}
                      className={inputClass}
                    />
                  </div>
                  {fieldMessage && (
                    <p className={cn("text-xs", toneClass(fieldTone))}>{fieldMessage}</p>
                  )}
                </div>
              )}

              {kind === "ticketing" && (
                <div className="space-y-2.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="qr-ticket-event" className="text-xs text-slate-600">
                        Komend event
                      </Label>
                      <button
                        type="button"
                        disabled={tkLoading}
                        onClick={() => void refetchTk()}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-[#041c3a] disabled:opacity-50"
                      >
                        <RefreshCw className={cn("h-3 w-3", tkLoading && "animate-spin")} />
                        Vernieuwen
                      </button>
                    </div>
                    <Select
                      value={effectiveFields.ticketEventId}
                      onValueChange={onSelectTicketEvent}
                      disabled={tkLoading || Boolean(tkError) || ticketEvents.length === 0}
                    >
                      <SelectTrigger
                        id="qr-ticket-event"
                        className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9"
                      >
                        <SelectValue
                          placeholder={
                            tkLoading
                              ? "Events laden…"
                              : ticketEvents.length === 0
                                ? "Geen komende events met ticketing"
                                : "Kies een event…"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {ticketEvents.map((event) => (
                          <SelectItem key={event.id} value={event.id}>
                            {formatTicketEventLabel(event)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {tkError && <p className={cn("text-xs", toneClass("error"))}>{tkError}</p>}

                  {!tkError && !tkLoading && ticketEvents.length === 0 && (
                    <p className="text-xs text-slate-500">
                      Geen komende events met ticketing actief.{" "}
                      <Link to="/ticketing" className="font-medium text-[#ed6425] hover:underline">
                        Naar Ticketing
                      </Link>
                    </p>
                  )}

                  {effectiveFields.ticketEventId && effectiveFields.url && (
                    <p className="break-all font-mono text-[11px] text-slate-400">
                      {effectiveFields.url}
                    </p>
                  )}
                  {fieldMessage && (
                    <p className={cn("text-xs", toneClass(fieldTone))}>{fieldMessage}</p>
                  )}
                </div>
              )}

              {kind === "feedback" && (
                <div className="space-y-2.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="qr-feedback-form" className="text-xs text-slate-600">
                        Open feedbackformulier
                      </Label>
                      <button
                        type="button"
                        disabled={fbLoading}
                        onClick={() => void refetchFb()}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-[#041c3a] disabled:opacity-50"
                      >
                        <RefreshCw className={cn("h-3 w-3", fbLoading && "animate-spin")} />
                        Vernieuwen
                      </button>
                    </div>
                    <Select
                      value={effectiveFields.feedbackFormId}
                      onValueChange={onSelectFeedbackForm}
                      disabled={fbLoading || Boolean(fbError) || openFeedbackForms.length === 0}
                    >
                      <SelectTrigger
                        id="qr-feedback-form"
                        className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9"
                      >
                        <SelectValue
                          placeholder={
                            fbLoading
                              ? "Formulieren laden…"
                              : openFeedbackForms.length === 0
                                ? "Geen open feedbackformulieren"
                                : "Kies een formulier…"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {openFeedbackForms.map((form) => (
                          <SelectItem key={form.id} value={form.id}>
                            {form.titel} · open tot {formatDateTime(form.closes_at)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {fbError && <p className={cn("text-xs", toneClass("error"))}>{fbError}</p>}

                  {!fbError && !fbLoading && openFeedbackForms.length === 0 && (
                    <p className="text-xs text-slate-500">
                      Er zijn geen open feedbackformulieren.{" "}
                      <Link to="/feedback" className="font-medium text-[#ed6425] hover:underline">
                        Naar Feedback
                      </Link>
                    </p>
                  )}

                  {effectiveFields.feedbackFormId && effectiveFields.url && (
                    <p className="break-all font-mono text-[11px] text-slate-400">
                      {effectiveFields.url}
                    </p>
                  )}
                  {fieldMessage && (
                    <p className={cn("text-xs", toneClass(fieldTone))}>{fieldMessage}</p>
                  )}
                </div>
              )}

              {kind === "tickettailor" && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs text-slate-500">
                    Verouderd: nieuwe events gebruiken de eigen ticketing.{" "}
                    <button
                      type="button"
                      className="font-medium text-[#041c3a] underline underline-offset-2"
                      onClick={() => setKind("ticketing")}
                    >
                      Ga naar Ticketing
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="qr-tt-event" className="text-xs text-slate-600">
                        Gepubliceerd TicketTailor-event
                      </Label>
                      <button
                        type="button"
                        disabled={ttLoading}
                        onClick={() => void refetchTt()}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-[#041c3a] disabled:opacity-50"
                      >
                        <RefreshCw className={cn("h-3 w-3", ttLoading && "animate-spin")} />
                        Vernieuwen
                      </button>
                    </div>
                    <Select
                      value={effectiveFields.ticketTailorEventId}
                      onValueChange={onSelectTicketTailorEvent}
                      disabled={ttLoading || Boolean(ttError) || publishedTtEvents.length === 0}
                    >
                      <SelectTrigger
                        id="qr-tt-event"
                        className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9"
                      >
                        <SelectValue
                          placeholder={
                            ttLoading
                              ? "Events laden…"
                              : publishedTtEvents.length === 0
                                ? "Geen gepubliceerde events"
                                : "Kies een event…"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {publishedTtEvents.map((event) => (
                          <SelectItem key={event.id} value={event.id}>
                            {formatTtOptionLabel(event)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {ttError && <p className={cn("text-xs", toneClass("error"))}>{ttError}</p>}

                  {!ttError && !ttLoading && publishedTtEvents.length === 0 && (
                    <p className="text-xs text-slate-500">
                      Er zijn geen events met status Published in TicketTailor.
                    </p>
                  )}

                  {effectiveFields.ticketTailorEventId && effectiveFields.url && (
                    <p className="break-all font-mono text-[11px] text-slate-400">
                      {effectiveFields.url}
                    </p>
                  )}
                  {fieldMessage && (
                    <p className={cn("text-xs", toneClass(fieldTone))}>{fieldMessage}</p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Uiterlijk */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
            <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#041c3a]">Uiterlijk</h2>
              {!isDefaultAppearance && (
                <button
                  type="button"
                  onClick={() =>
                    setAppearance((cur) => ({
                      ...DEFAULT_APPEARANCE,
                      caption: cur.caption,
                      exportSize: cur.exportSize,
                    }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition-colors hover:text-[#041c3a]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Standaard
                </button>
              )}
            </header>

            <div className="space-y-4 p-5">
              {/* Huisstijl presets met kleurstalen */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-600">Huisstijl</Label>
                <div role="group" aria-label="Huisstijl" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PRESETS.map((preset) => {
                    const selected = preset.fg === appearance.fg && preset.bg === appearance.bg;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => patchAppearance({ fg: preset.fg, bg: preset.bg })}
                        className={cn(
                          "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-all",
                          selected
                            ? "border-[#041c3a] bg-[#041c3a]/4 text-[#041c3a] ring-1 ring-[#041c3a]"
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-[#041c3a]",
                        )}
                      >
                        <span
                          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-slate-300/80"
                          style={{ background: preset.bg }}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: preset.fg }}
                          />
                        </span>
                        <span className="truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Aangepaste kleuren */}
              <div className="flex flex-col gap-3 sm:flex-row">
                <HexColorField
                  label="Codekleur"
                  value={appearance.fg}
                  onChange={(fg) => patchAppearance({ fg })}
                />
                <HexColorField
                  label="Achtergrond"
                  value={appearance.bg}
                  onChange={(bg) => patchAppearance({ bg })}
                />
              </div>

              {/* Stijl & Foutcorrectie */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="qr-style" className="text-xs text-slate-600">
                    Patroonstijl
                  </Label>
                  <Select
                    value={appearance.style}
                    onValueChange={(value) =>
                      patchAppearance({ style: value as Appearance["style"] })
                    }
                  >
                    <SelectTrigger
                      id="qr-style"
                      className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {STYLE_OPTIONS.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="qr-ec" className="text-xs text-slate-600">
                      Foutcorrectie
                    </Label>
                    <span className="text-[11px] text-slate-400">Actief: {levelName(activeLevel)}</span>
                  </div>
                  <Select
                    value={appearance.ec}
                    onValueChange={(value) =>
                      patchAppearance({ ec: value as Appearance["ec"] })
                    }
                  >
                    <SelectTrigger
                      id="qr-ec"
                      className="w-full border-slate-200 bg-white text-sm data-[size=default]:h-9"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {EC_OPTIONS.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Opties */}
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-slate-50/40">
                <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div>
                    <span className="block font-medium text-[#041c3a]">Kleurverloop</span>
                    <span className="text-[11px] text-slate-400">
                      Subtiele gradient over de QR-code
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 accent-[#041c3a]"
                    checked={appearance.gradient}
                    onChange={(event) => patchAppearance({ gradient: event.target.checked })}
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div>
                    <span className="block font-medium text-[#041c3a]">Oranje hoekaccenten</span>
                    <span className="text-[11px] text-slate-400">
                      AFC-oranje op de drie zoekpatronen in de hoeken
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 accent-[#041c3a]"
                    checked={appearance.accentEyes}
                    onChange={(event) => patchAppearance({ accentEyes: event.target.checked })}
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div>
                    <span className="block font-medium text-[#041c3a]">AFC-logo in het midden</span>
                    <span className="text-[11px] text-slate-400">
                      Past zich automatisch aan ({isLight(appearance.bg) ? "donkerblauw" : "wit"})
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 accent-[#041c3a]"
                    checked={appearance.logo}
                    onChange={(event) => patchAppearance({ logo: event.target.checked })}
                  />
                </label>
              </div>

              {/* Sliders */}
              <div className="grid gap-4 pt-1 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <Label htmlFor="qr-logo-size" className="text-xs text-slate-600">
                      Logogrootte
                    </Label>
                    <span className="text-[11px] text-slate-400">
                      {logoSizeName(appearance.logoSize)}
                      {logoLimited ? " (begrensd)" : ""}
                    </span>
                  </div>
                  <input
                    id="qr-logo-size"
                    type="range"
                    min={0.3}
                    max={0.62}
                    step={0.01}
                    disabled={!appearance.logo}
                    value={appearance.logoSize}
                    onChange={(event) => patchAppearance({ logoSize: Number(event.target.value) })}
                    className="w-full accent-[#041c3a] disabled:opacity-35"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <Label htmlFor="qr-quiet" className="text-xs text-slate-600">
                      Rustzone (marge)
                    </Label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {Math.round(appearance.quiet * 100)}%
                    </span>
                  </div>
                  <input
                    id="qr-quiet"
                    type="range"
                    min={0.02}
                    max={0.12}
                    step={0.005}
                    value={appearance.quiet}
                    onChange={(event) => patchAppearance({ quiet: Number(event.target.value) })}
                    className="w-full accent-[#041c3a]"
                  />
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* ── Rechterkolom: Voorbeeld & Export ── */}
        <aside className="lg:sticky lg:top-24 print:static">
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs print:border-0 print:bg-transparent print:shadow-none">
            <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 print:hidden">
              <h2 className="text-sm font-semibold text-[#041c3a]">Voorbeeld</h2>
              {showSample ? (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                  Voorbeeldcode
                </span>
              ) : awaitingScan ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <Loader2 className="h-3 w-3 animate-spin" /> Controleren…
                </span>
              ) : scanTone === "ok" && contrast.tone === "ok" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200/70">
                  <CheckCircle2 className="h-3 w-3" /> Scanbaar
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200/70">
                  <AlertTriangle className="h-3 w-3" /> Let op
                </span>
              )}
            </header>

            {/* QR canvas */}
            <div className="border-b border-slate-100 bg-[#f0f2f5] p-5 print:border-0 print:bg-transparent print:p-0">
              <div
                id="qr-print-sheet"
                className={cn(
                  "relative mx-auto max-w-[320px] rounded-xl border border-black/8 p-4 shadow-2xs print:max-w-[360px] print:border-0 print:shadow-none",
                  showSample && "pt-8 print:pt-4",
                )}
                style={{ background: appearance.bg }}
              >
                {showSample && (
                  <span className="absolute left-1/2 top-2.5 -translate-x-1/2 rounded-full bg-[#ed6425] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white print:hidden">
                    VOORBEELD
                  </span>
                )}
                <div
                  ref={frameRef}
                  className="mx-auto aspect-square w-full [&_svg]:h-full [&_svg]:w-full"
                />
                {appearance.caption && (
                  <p
                    className="mt-2 text-center text-sm font-bold"
                    style={{ color: isLight(appearance.bg) ? "#041c3a" : "#FFFFFF" }}
                  >
                    {appearance.caption}
                  </p>
                )}
              </div>
            </div>

            {/* Bijschrift, inhoud & export */}
            <div className="space-y-4 p-4 print:hidden">
              {/* Compacte kwaliteitscheck */}
              <div className="space-y-1 rounded-lg border border-slate-200/70 bg-slate-50/60 px-3 py-2.5 text-xs">
                <p className={toneClass(contrast.tone)}>{contrast.text}</p>
                {scanText && <p className={toneClass(scanTone)}>{scanText}</p>}
              </div>

              {/* Bijschrift */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="qr-caption" className="text-xs text-slate-600">
                    Bijschrift <span className="font-normal text-slate-400">(optioneel)</span>
                  </Label>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {appearance.caption.length}/60
                  </span>
                </div>
                <Input
                  id="qr-caption"
                  maxLength={60}
                  value={appearance.caption}
                  placeholder="bv. Naam van het event"
                  onChange={(event) => patchAppearance({ caption: event.target.value.slice(0, 60) })}
                  className={cn(inputClass, "h-9")}
                />
              </div>

              {/* Gecodeerde inhoud */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600">Gecodeerde inhoud</span>
                  <button
                    type="button"
                    disabled={!activePayload || exporting}
                    onClick={() => void onCopy()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition-colors hover:text-[#041c3a] disabled:pointer-events-none disabled:opacity-40"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Gekopieerd" : "Kopieer"}
                  </button>
                </div>
                <p className="break-all rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600">
                  {derived.payload.ok
                    ? derived.payload.value
                    : "Vul links een geldige inhoud in om de QR-code te genereren."}
                </p>
              </div>

              {/* Export */}
              <div className="space-y-2.5 border-t border-slate-100 pt-3.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="qr-size" className="text-xs text-slate-600">
                    Exportresolutie
                  </Label>
                  <Select
                    value={String(appearance.exportSize)}
                    onValueChange={(value) =>
                      patchAppearance({ exportSize: Number(value) as Appearance["exportSize"] })
                    }
                  >
                    <SelectTrigger
                      id="qr-size"
                      className="w-44 border-slate-200 bg-white text-xs data-[size=default]:h-8"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {EXPORT_SIZES.map((item) => (
                        <SelectItem key={item.id} value={String(item.id)}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {EXPORT_FORMATS.map((ext) => (
                    <Button
                      key={ext}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canExport}
                      onClick={() => void onExport(ext)}
                      className="h-8 border-slate-200 bg-white text-xs font-semibold uppercase text-[#041c3a] hover:border-[#041c3a]/40 hover:bg-slate-50"
                    >
                      {ext}
                    </Button>
                  ))}
                </div>

                {exportStatus && (
                  <p className={cn("text-xs", toneClass(exportStatus.tone))}>{exportStatus.text}</p>
                )}

                <p className="text-[11px] text-slate-400">
                  Lokaal gegenereerd in je browser — gegevens worden niet verstuurd of opgeslagen.
                </p>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </AppLayout>
  );
}
