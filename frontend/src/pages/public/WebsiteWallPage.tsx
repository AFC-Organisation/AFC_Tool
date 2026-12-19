import { useEffect, useState, type CSSProperties } from 'react';
import { supabase } from '@/lib/supabase';
import { websiteBannerUrl } from '@/lib/websiteBanner';
import { isEventAcceptingRegistrations, ticketPublicUrl } from '@/lib/ticketing';
import type { EventType } from '@/types/event';

type WallKind = Extract<EventType, 'event' | 'workshop' | 'project'>;

type WallItem = {
  id: string;
  titel: string;
  event_datum: string | null;
  ticket_slug: string | null;
  ticket_enabled: boolean;
  ticket_is_open: boolean;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  ticket_image_path: string | null;
  website_banner_path: string | null;
};

const COPY: Record<WallKind, { title: string; upcoming: string; past: string; memory: string }> = {
  event: {
    title: 'Events',
    upcoming: 'Komende events',
    past: 'Vorige events',
    memory: 'Memory wall: neem een kijkje door onze afgelopen events :)',
  },
  workshop: {
    title: 'Workshops',
    upcoming: 'Komende workshops',
    past: 'Vorige workshops',
    memory: 'Memory wall: neem een kijkje door onze afgelopen workshops :)',
  },
  project: {
    title: 'Projects',
    upcoming: 'Komende projects',
    past: 'Vorige projects',
    memory: 'Memory wall: neem een kijkje door onze afgelopen projects :)',
  },
};

const TILTS = [-3, 2, -2, 1.5];
const TAPE = ['236,101,37', '8,28,60'];
const TAPE_TILT = [-5, 4, -3, 3];

function todayInBrussels(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
}

function formatWallDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('nl-BE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

function imageUrl(path: string | null): string | null {
  return websiteBannerUrl(path);
}

function Polaroid({ item, index }: { item: WallItem; index: number }) {
  const img = imageUrl(item.website_banner_path || item.ticket_image_path);
  const open =
    Boolean(item.ticket_slug) &&
    isEventAcceptingRegistrations({ ...item, deleted_at: null });
  const style = {
    '--tilt': `${TILTS[index % TILTS.length]}deg`,
    '--tape-rgb': TAPE[index % TAPE.length],
    '--tape-tilt': `${TAPE_TILT[index % TAPE_TILT.length]}deg`,
  } as CSSProperties;
  const body = (
    <>
      <div className="wall-photo">
        {img ? <img src={img} alt="" loading="lazy" /> : null}
      </div>
      <div className="wall-caption">
        <h3>{item.titel}</h3>
        {item.event_datum ? <p>{formatWallDate(item.event_datum)}</p> : null}
      </div>
    </>
  );
  const className = img ? 'wall-item' : 'wall-item placeholder';

  if (open && item.ticket_slug) {
    return (
      <a
        className={className}
        style={style}
        href={ticketPublicUrl(item.ticket_slug)}
        target="_top"
      >
        {body}
      </a>
    );
  }

  return (
    <div className={className} style={style}>
      {body}
    </div>
  );
}

function WallSection({
  heading,
  sub,
  items,
  empty,
}: {
  heading: string;
  sub?: string;
  items: WallItem[];
  empty: string;
}) {
  return (
    <section className="afc-wall">
      <div className="wrap">
        <h2 className="wall-heading">{heading}</h2>
        {sub ? <p className="wall-sub">{sub}</p> : <div className="wall-sub" />}
        {items.length === 0 ? (
          <p className="wall-empty">{empty}</p>
        ) : (
          <div className="wall-grid">
            {items.map((item, index) => (
              <Polaroid key={item.id} item={item} index={index} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default function WebsiteWallPage({ kind }: { kind: WallKind }) {
  const copy = COPY[kind];
  const [items, setItems] = useState<WallItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = `${copy.title} | AFC Gent`;
  }, [copy.title]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error: rpcError } = await supabase.rpc('get_website_wall', { p_type: kind });
      if (cancelled) return;
      if (rpcError) {
        setError('De website-lijst kon niet geladen worden.');
        setItems([]);
      } else {
        const parsed = typeof data === 'string' ? JSON.parse(data) : data;
        setError(null);
        setItems(Array.isArray(parsed) ? (parsed as WallItem[]) : []);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [kind]);

  useEffect(() => {
    if (loading) return;
    const send = () => {
      if (window.parent === window) return;
      window.parent.postMessage(
        { type: 'afc-embed-height', height: document.documentElement.scrollHeight },
        '*',
      );
    };
    send();
    const observer = new ResizeObserver(send);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [loading, items, error]);

  const today = todayInBrussels();
  const upcoming = items
    .filter((item) => !item.event_datum || item.event_datum >= today)
    .sort((a, b) => (a.event_datum ?? '9999').localeCompare(b.event_datum ?? '9999'));
  const past = items
    .filter((item) => item.event_datum && item.event_datum < today)
    .sort((a, b) => (b.event_datum ?? '').localeCompare(a.event_datum ?? ''));

  return (
    <main className="afc-embed">
      {loading ? (
        <section className="afc-wall">
          <p className="wall-empty">Laden…</p>
        </section>
      ) : error ? (
        <section className="afc-wall">
          <p className="wall-empty">{error}</p>
        </section>
      ) : (
        <>
          <WallSection
            heading={copy.upcoming}
            items={upcoming}
            empty="Er staat momenteel niets gepland."
          />
          <WallSection
            heading={copy.past}
            sub={copy.memory}
            items={past}
            empty="De memory wall is nog leeg."
          />
        </>
      )}
    </main>
  );
}
