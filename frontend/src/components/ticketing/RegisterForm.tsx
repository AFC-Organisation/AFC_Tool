import { useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { AudienceFields } from '@/components/ticketing/AudienceFields';
import { FormCard } from '@/components/ticketing/FormCard';
import { PhoneInput } from '@/components/ticketing/PhoneInput';
import { SelectField } from '@/components/ticketing/SelectField';
import { FOOD_OPTIONS } from '@/lib/food';
import { registerForEvent } from '@/hooks/useTicketing';
import { ticketViewPath } from '@/lib/ticketing';
import { cn } from '@/lib/utils';

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function RegisterForm({
  eventSlug,
  cvRequired = true,
  waitlistMode = false,
  header,
}: {
  eventSlug: string;
  cvRequired?: boolean;
  /** When true, submit joins the waitlist (event is sold out). */
  waitlistMode?: boolean;
  /** Titel en uitleg bovenaan de eerste kaart. */
  header?: ReactNode;
}) {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [foodPreference, setFoodPreference] = useState('');
  const extraRequired = foodPreference === 'andere';

  function pickFile(file: File | null) {
    setError(null);
    if (!file) {
      setCvFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Upload een geldig PDF-bestand voor je CV.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('Je CV mag maximaal 15 MB groot zijn.');
      return;
    }
    setCvFile(file);
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const form = event.currentTarget;
    const data = new FormData(form);
    const chosenCv = cvFile ?? (data.get('cv') as File | null);

    try {
      if (cvRequired && !chosenCv?.size) throw new Error('Upload een CV als PDF.');
      const result = await registerForEvent({
        eventSlug,
        name: String(data.get('name') ?? ''),
        email: String(data.get('email') ?? ''),
        phone: String(data.get('phone') ?? ''),
        foodPreference: String(data.get('foodPreference') ?? ''),
        extraInfo: String(data.get('extraInfo') ?? ''),
        audience: {
          institution: String(data.get('institution') ?? ''),
          institutionOther: String(data.get('institutionOther') ?? ''),
          faculty: String(data.get('faculty') ?? ''),
          facultyOther: String(data.get('facultyOther') ?? ''),
          studyProgram: String(data.get('studyProgram') ?? ''),
          studyYear: String(data.get('studyYear') ?? ''),
          studyYearOther: String(data.get('studyYearOther') ?? ''),
          channel: String(data.get('channel') ?? ''),
          channelOther: String(data.get('channelOther') ?? ''),
        },
        cvFile: chosenCv?.size ? chosenCv : null,
        allowWaitlist: waitlistMode,
      });
      const params = new URLSearchParams({
        nieuw: '1',
        mail: '0',
        ...(result.waitlisted ? { waitlist: '1' } : {}),
      });
      navigate(
        `${ticketViewPath(result.eventSlug, result.token)}?${params.toString()}`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Inschrijven is niet gelukt.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-6">
      <input type="hidden" name="eventSlug" value={eventSlug} />

      <FormCard>
        {header}
        <div className="grid gap-4">
          {waitlistMode ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-accent/25 bg-accent/8 px-4 py-3 text-sm leading-relaxed text-ink">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <p>
                Dit event is volzet. Door dit formulier in te dienen kom je op de{' '}
                <strong>wachtlijst</strong>. Je ontvangt nog geen ticket; zodra er een plaats vrijkomt,
                brengen we je als eerste op de hoogte.
              </p>
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="name">
              Volledige naam <span className="text-accent">*</span>
            </label>
            <input
              id="name"
              name="name"
              autoComplete="name"
              required
              maxLength={120}
              placeholder="Voornaam Achternaam"
            />
          </div>

          <div className="field">
            <label htmlFor="email">
              E-mailadres <span className="text-accent">*</span>
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="naam@domein.com"
            />
          </div>

          <div className="field">
            <label htmlFor="phone">
              Telefoonnummer <span className="text-accent">*</span>
            </label>
            <PhoneInput id="phone" name="phone" required />
          </div>

          <SelectField
            name="foodPreference"
            label="Voedselvoorkeur"
            options={FOOD_OPTIONS}
            onChange={setFoodPreference}
          />

          <div className="field">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="extraInfo">
                Extra info {extraRequired ? <span className="text-accent">*</span> : null}
              </label>
              <span className="text-xs text-muted">
                {extraRequired ? 'Verplicht bij Andere' : 'Optioneel'}
              </span>
            </div>
            <textarea
              id="extraInfo"
              name="extraInfo"
              rows={3}
              maxLength={2000}
              required={extraRequired}
              placeholder={
                extraRequired
                  ? 'Beschrijf je allergie of andere voorkeur…'
                  : 'Allergieën, opmerkingen of extra context…'
              }
            />
          </div>

          {cvRequired ? (
            <div className="field">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="cv">
                  CV (PDF) <span className="text-accent">*</span>
                </label>
                <span className="text-xs text-muted">Max. 15 MB</span>
              </div>

              <input
                ref={fileInputRef}
                id="cv"
                name="cv"
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
              />

              {cvFile ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper/55 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-forest/8 text-forest">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{cvFile.name}</p>
                      <p className="text-xs text-muted">{formatBytes(cvFile.size)} · PDF</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => pickFile(null)}
                    aria-label="CV verwijderen"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-white hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    pickFile(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className={cn(
                    'group flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-5 text-center transition',
                    dragging
                      ? 'border-accent bg-accent/6'
                      : 'border-line bg-paper/40 hover:border-[#b8c4d4] hover:bg-paper/75',
                  )}
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-forest shadow-2xs ring-1 ring-line/70 transition group-hover:text-accent">
                    <Upload className="h-4 w-4" />
                  </div>
                  <p className="text-sm font-semibold text-ink">
                    Klik om je CV te uploaden{' '}
                    <span className="font-normal text-muted">of sleep een PDF hierheen</span>
                  </p>
                  <p className="text-xs text-muted">Enkel PDF-bestanden · maximaal 15 MB</p>
                </button>
              )}
            </div>
          ) : null}
        </div>
      </FormCard>

      <FormCard>
        <div className="mb-6 border-b border-line/70 pb-5">
          <h2 className="serif text-2xl sm:text-[28px] leading-tight text-ink">Over jou</h2>
          <p className="mt-1.5 text-sm leading-6 text-muted">
            Zo weten we wie we bereiken en via welk kanaal.
          </p>
        </div>
        <div className="grid gap-4">
          <AudienceFields />

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{error}</p>
            </div>
          ) : null}

          <div className="pt-2">
            <button
              type="submit"
              disabled={pending}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-forest px-5 py-3.5 text-[15px] font-semibold text-card shadow-sm transition hover:bg-navy-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {waitlistMode ? 'Bezig met inschrijving wachtlijst…' : 'Bezig met inschrijven…'}
                </>
              ) : (
                <>
                  {waitlistMode ? 'Inschrijven op wachtlijst' : 'Inschrijving bevestigen'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
            <p className="mt-2.5 text-center text-xs text-muted">
              {waitlistMode
                ? 'Je plaats op de wachtlijst wordt direct geregistreerd.'
                : 'Na inschrijving krijg je een QR-code te zien, alsook doorgemailed.'}
            </p>
          </div>
        </div>
      </FormCard>
    </form>
  );
}
