import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Clock3, Loader2, Lock, SearchX } from 'lucide-react';
import { PublicLayout } from '@/components/ticketing/PublicLayout';
import { FeedbackFieldInput } from '@/components/feedback/FeedbackFieldInput';
import { fetchPublicFeedbackForm, submitFeedback } from '@/hooks/useFeedbackForms';
import { formatDateTime } from '@/lib/datetime';
import { validateAnswer } from '@/lib/feedback';
import type { FeedbackAnswer, PublicFeedbackForm } from '@/types/feedback';

export default function PublicFeedbackPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  // key: bij een andere link alle state (antwoorden, fouten, …) opnieuw beginnen
  return <FeedbackFormView key={slug} slug={slug} />;
}

function FeedbackFormView({ slug }: { slug: string }) {
  const [data, setData] = useState<PublicFeedbackForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, FeedbackAnswer>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPublicFeedbackForm(slug)
      .then((res) => !cancelled && setData(res))
      .catch((err: unknown) => !cancelled && setLoadError(err instanceof Error ? err.message : 'Laden mislukt'));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Sluitingsdatum verstreken terwijl de pagina open staat → formulier blokkeren.
  const closesAt = data?.status === 'open' ? new Date(data.form.closes_at).getTime() : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!closesAt) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [closesAt]);
  const expired = closesAt !== null && now >= closesAt;

  function setAnswer(id: string, value: FeedbackAnswer | undefined) {
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
    setErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (data?.status !== 'open' || expired) return;
    const nextErrors: Record<string, string> = {};
    for (const field of data.form.fields) {
      const err = validateAnswer(field, answers[field.id]);
      if (err) nextErrors[field.id] = err;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      const first = formRef.current?.querySelector(`[aria-labelledby="${Object.keys(nextErrors)[0]}-label"]`);
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const payload: Record<string, FeedbackAnswer> = {};
    for (const [k, v] of Object.entries(answers)) payload[k] = typeof v === 'string' ? v.trim() : v;

    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitFeedback(slug, payload);
      setDone(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Indienen mislukt.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PublicLayout>
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 pb-16">
        {!data && !loadError && (
          <div className="flex items-center justify-center gap-2 py-24 text-muted">
            <Loader2 className="h-5 w-5 animate-spin" /> Laden…
          </div>
        )}

        {loadError && (
          <StateCard icon={<SearchX className="h-8 w-8" />} title="Er ging iets mis">
            {loadError}
          </StateCard>
        )}

        {data?.status === 'not_found' && (
          <StateCard icon={<SearchX className="h-8 w-8" />} title="Formulier niet gevonden">
            Deze feedbacklink bestaat niet (meer). Controleer de link of QR-code.
          </StateCard>
        )}

        {(data?.status === 'closed' || (data?.status === 'open' && expired && !done)) && (
          <StateCard icon={<Lock className="h-8 w-8" />} title="Dit feedbackformulier is gesloten">
            {data.form.titel}
            {data.form.event_titel ? ` · ${data.form.event_titel}` : ''}
            <br />
            Feedback geven kon tot {formatDateTime(data.form.closes_at)}. Bedankt voor je interesse!
          </StateCard>
        )}

        {done && data?.status === 'open' && (
          <StateCard icon={<CheckCircle2 className="h-8 w-8 text-ok" />} title="Bedankt voor je feedback!">
            <span className="whitespace-pre-line">
              {data.form.bedankt_tekst?.trim() ||
                'Je antwoorden zijn goed ontvangen. Hiermee maken we onze volgende activiteiten nog beter.'}
            </span>
          </StateCard>
        )}

        {data?.status === 'open' && !expired && !done && (
          <>
            <section className="mb-8 pt-4">
              {data.form.event_titel && (
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">
                  {data.form.event_titel}
                </p>
              )}
              <h1 className="serif mt-2 text-3xl text-ink sm:text-4xl">{data.form.titel}</h1>
              {data.form.beschrijving && (
                <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-muted">
                  {data.form.beschrijving}
                </p>
              )}
              <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
                <Clock3 className="h-3.5 w-3.5" /> Open tot {formatDateTime(data.form.closes_at)}
              </p>
            </section>

            <form
              ref={formRef}
              onSubmit={onSubmit}
              noValidate
              className="space-y-7 rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-8"
            >
              {data.form.fields.map((field) => (
                <FeedbackFieldInput
                  key={field.id}
                  field={field}
                  value={answers[field.id]}
                  onChange={(v) => setAnswer(field.id, v)}
                  error={errors[field.id]}
                  disabled={submitting}
                />
              ))}

              {data.form.fields.some((f) => f.required) && (
                <p className="text-xs text-muted">
                  Velden met <span className="text-accent">*</span> zijn verplicht.
                </p>
              )}

              {submitError && (
                <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-forest px-5 py-3.5 font-semibold text-white transition hover:bg-navy-hover disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Feedback versturen
              </button>
            </form>
          </>
        )}
      </main>
    </PublicLayout>
  );
}

function StateCard({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-8 rounded-3xl border border-line bg-white px-6 py-14 text-center shadow-sm">
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-paper text-ink">
        {icon}
      </div>
      <h1 className="serif text-2xl text-ink">{title}</h1>
      <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-muted">{children}</p>
    </div>
  );
}
