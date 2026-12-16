import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PublicLayout } from '@/components/ticketing/PublicLayout';
import { RegisterForm } from '@/components/ticketing/RegisterForm';
import { RichTextContent } from '@/components/ticketing/RichTextContent';
import {
  fetchEventBySlug,
  fetchEventTicketStatus,
  type EventTicketStatus,
} from '@/hooks/useTicketing';
import { formatEventDate } from '@/lib/datetime';
import { isEventAcceptingRegistrations, ticketHomePath } from '@/lib/ticketing';
import type { Event } from '@/types/event';
import { supabase } from '@/lib/supabase';

function imageUrl(path: string | null | undefined) {
  if (!path) return null;
  const { data } = supabase.storage.from('ticket-images').getPublicUrl(path);
  return data.publicUrl;
}

export default function PublicEventDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const [event, setEvent] = useState<Event | null>(null);
  const [status, setStatus] = useState<EventTicketStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    (async () => {
      setLoading(true);
      try {
        const [data, ticketStatus] = await Promise.all([
          fetchEventBySlug(slug),
          fetchEventTicketStatus(slug).catch(() => null),
        ]);
        setEvent(data);
        setStatus(ticketStatus);
        if (!data) setError('Event niet gevonden.');
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Laden mislukt');
      } finally {
        setLoading(false);
      }
    })();
  }, [slug]);

  if (loading) {
    return (
      <PublicLayout>
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-20 pt-4">
          <p className="text-muted">Laden…</p>
        </main>
      </PublicLayout>
    );
  }

  if (error || !event) {
    return (
      <PublicLayout>
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-20 pt-4">
          <p className="rounded-[28px] border border-accent/30 bg-accent/10 px-6 py-8 text-accent">
            {error ?? 'Event niet gevonden.'}
          </p>
          <p className="mt-8">
            <Link to={ticketHomePath()} className="text-sm text-muted hover:text-ink">
              ← Alle events
            </Link>
          </p>
        </main>
      </PublicLayout>
    );
  }

  const open = isEventAcceptingRegistrations(event);
  const soldOut = Boolean(status?.soldOut);
  const waitlistEnabled = Boolean(status?.waitlistEnabled ?? event.waitlist_enabled);
  const cvRequired = status?.cvRequired ?? event.cv_required !== false;
  const canRegister = open && (!soldOut || waitlistEnabled);
  const waitlistMode = open && soldOut && waitlistEnabled;
  const longText = event.ticket_description || event.ticket_intro || event.beschrijving_website;
  const img = imageUrl(event.ticket_image_path);
  const when = event.event_datum
    ? event.start_tijd
      ? `${event.event_datum}T${event.start_tijd}`
      : event.event_datum
    : null;

  const statusLabel = !open
    ? 'Inschrijving gesloten'
    : waitlistMode
      ? 'Wachtlijst open'
      : soldOut
        ? 'Volzet'
        : 'Inschrijfpagina';

  return (
    <PublicLayout>
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-12 px-6 pb-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        <section className="max-w-xl pt-4">
          {img ? (
            <img
              src={img}
              alt=""
              className="mb-8 h-56 w-full rounded-[28px] object-cover"
            />
          ) : null}
          <p className="text-sm tracking-[0.18em] uppercase text-accent">{statusLabel}</p>
          <h1 className="serif mt-4 text-5xl leading-[1.05] sm:text-6xl">
            {event.titel}
          </h1>
          {(when ||
            event.locatie ||
            status?.maxDeelnemers != null ||
            event.registration_opens_at ||
            event.registration_closes_at) && (
            <dl className="mt-8 grid gap-4 border-b border-line pb-7 text-sm">
              {when ? (
                <div>
                  <dt className="text-muted">Wanneer</dt>
                  <dd className="mt-0.5 text-[15px] font-medium text-ink">
                    {formatEventDate(when)}
                  </dd>
                </div>
              ) : null}
              {event.locatie ? (
                <div>
                  <dt className="text-muted">Waar</dt>
                  <dd className="mt-0.5 text-[15px] font-medium text-ink">{event.locatie}</dd>
                </div>
              ) : null}
              {status?.maxDeelnemers != null ? (
                <div>
                  <dt className="text-muted">Plaatsen</dt>
                  <dd className="mt-0.5 text-[15px] font-medium text-ink">
                    {status.confirmedCount} / {status.maxDeelnemers} bevestigd
                    {status.waitlistCount > 0
                      ? ` · ${status.waitlistCount} op wachtlijst`
                      : ''}
                  </dd>
                </div>
              ) : null}
              {(event.registration_opens_at || event.registration_closes_at) && (
                <div>
                  <dt className="text-muted">Inschrijfperiode</dt>
                  <dd className="mt-0.5 text-[15px] font-medium text-ink">
                    {event.registration_opens_at
                      ? formatEventDate(event.registration_opens_at)
                      : 'Nu'}
                    {' → '}
                    {event.registration_closes_at
                      ? formatEventDate(event.registration_closes_at)
                      : 'geen einddatum'}
                  </dd>
                </div>
              )}
            </dl>
          )}
          <RichTextContent
            content={longText}
            fallback="Schrijf je in voor dit event."
            className="mt-7 text-[15px] leading-[1.7] text-muted"
          />

          <p className="mt-8">
            <Link to={ticketHomePath()} className="text-sm text-muted hover:text-ink">
              ← Alle events
            </Link>
          </p>
        </section>
        <section className="overflow-hidden rounded-3xl border border-line/90 bg-card shadow-[0_18px_45px_-22px_rgba(8,28,60,0.16)] lg:sticky lg:top-8">
          <div className="h-1 w-full bg-gradient-to-r from-[#041c3a] via-[#041c3a] to-[#ec6525]" />
          <div className="p-6 sm:p-8">
            {canRegister && event.ticket_slug ? (
              <>
                <div className="mb-6 border-b border-line/70 pb-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="serif text-2xl sm:text-[28px] leading-tight text-ink">
                      {waitlistMode ? 'Wachtlijst' : 'Jouw gegevens'}
                    </h2>
                    {cvRequired && (
                      <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-accent">
                        CV vereist
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm leading-6 text-muted">
                    {cvRequired
                      ? 'Vul hieronder je gegevens in en voeg je CV (PDF) toe om je plaats te reserveren.'
                      : 'Vul hieronder je gegevens in om je inschrijving te voltooien.'}
                  </p>
                </div>
                <RegisterForm
                  eventSlug={event.ticket_slug}
                  cvRequired={cvRequired}
                  waitlistMode={waitlistMode}
                />
              </>
            ) : (
              <>
                <h2 className="serif text-2xl sm:text-[28px] text-ink">
                  {soldOut && open ? 'Volzet' : 'Niet beschikbaar'}
                </h2>
                <p className="mt-3 text-sm leading-6 text-muted">
                  {soldOut && open
                    ? 'Dit event is volzet en er is geen wachtlijst geopend.'
                    : 'Inschrijven voor dit event is momenteel niet mogelijk.'}
                </p>
                <Link
                  to="/afgelopen"
                  className="mt-6 inline-flex rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-paper/60"
                >
                  Bekijk afgelopen events
                </Link>
              </>
            )}
          </div>
        </section>
      </main>
    </PublicLayout>
  );
}
