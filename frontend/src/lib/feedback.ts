import { toast } from 'sonner';
import type {
  FeedbackAnswer,
  FeedbackField,
  FeedbackFieldType,
  FeedbackForm,
  FeedbackFormStatus,
} from '@/types/feedback';

export const FIELD_TYPES: { type: FeedbackFieldType; label: string; description: string }[] = [
  { type: 'stars', label: 'Sterren', description: 'Bv. 1 tot 5 sterren' },
  { type: 'scale', label: 'Score op …', description: 'Bv. een score op 10' },
  { type: 'short_text', label: 'Kort antwoord', description: 'Eén regel tekst' },
  { type: 'long_text', label: 'Lang antwoord', description: 'Meerdere regels tekst' },
  { type: 'choice', label: 'Eén keuze', description: 'Kies één optie' },
  { type: 'checkboxes', label: 'Meerdere keuzes', description: 'Vink aan wat past' },
  { type: 'email', label: 'E-mailadres', description: 'Bv. voor een follow-up' },
];

export const FIELD_TYPE_LABELS: Record<FeedbackFieldType, string> = Object.fromEntries(
  FIELD_TYPES.map((t) => [t.type, t.label]),
) as Record<FeedbackFieldType, string>;

export function newFieldId(): string {
  return `f_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
}

export function createField(type: FeedbackFieldType): FeedbackField {
  const base = { id: newFieldId(), type, required: false };
  switch (type) {
    case 'stars':
      return { ...base, label: 'Hoe tevreden ben je?', max: 5, required: true };
    case 'scale':
      return {
        ...base,
        label: 'Hoe waarschijnlijk is het dat je dit aanraadt aan een vriend?',
        min: 0,
        max: 10,
        minLabel: 'Helemaal niet',
        maxLabel: 'Zeker wel',
      };
    case 'short_text':
      return { ...base, label: 'Nieuwe vraag' };
    case 'long_text':
      return { ...base, label: 'Wat kon er beter?' };
    case 'choice':
      return { ...base, label: 'Hoe heb je dit event gevonden?', options: ['Instagram', 'Vrienden', 'Affiche'] };
    case 'checkboxes':
      return { ...base, label: 'Welke onderdelen vond je interessant?', options: ['Optie 1', 'Optie 2'] };
    case 'email':
      return { ...base, label: 'E-mailadres (optioneel)' };
  }
}

/** Standaardformulier na een event / workshop / project. */
export function defaultEventFields(): FeedbackField[] {
  return [
    { id: newFieldId(), type: 'stars', label: 'Hoe tevreden ben je in het algemeen?', max: 5, required: true },
    { id: newFieldId(), type: 'stars', label: 'Hoe beoordeel je de inhoud / sprekers?', max: 5, required: false },
    {
      id: newFieldId(),
      type: 'scale',
      label: 'Hoe waarschijnlijk is het dat je een volgend AFC-event bijwoont?',
      min: 0,
      max: 10,
      minLabel: 'Helemaal niet',
      maxLabel: 'Zeker wel',
      required: false,
    },
    { id: newFieldId(), type: 'long_text', label: 'Wat was je favoriete onderdeel?', required: false },
    { id: newFieldId(), type: 'long_text', label: 'Wat kon er beter?', required: false },
    { id: newFieldId(), type: 'long_text', label: 'Andere opmerkingen', required: false },
  ];
}

export function feedbackPublicPath(slug: string): string {
  return `/f/${slug}`;
}

export function feedbackPublicUrl(slug: string): string {
  const origin =
    (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined)?.replace(/\/$/, '') ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  return `${origin}${feedbackPublicPath(slug)}`;
}

export function formStatus(form: Pick<FeedbackForm, 'is_active' | 'closes_at'>): FeedbackFormStatus {
  if (!form.is_active) return 'concept';
  return new Date(form.closes_at).getTime() > Date.now() ? 'open' : 'gesloten';
}

export function isFormOpen(form: Pick<FeedbackForm, 'is_active' | 'closes_at' | 'deleted_at'>): boolean {
  return !form.deleted_at && formStatus(form) === 'open';
}

/** Valideert het formulier vóór opslaan; geeft een foutmelding of null. */
export function validateForm(input: {
  titel: string;
  slug: string;
  closes_at: string | null;
  fields: FeedbackField[];
}): string | null {
  if (input.titel.trim().length < 2) return 'Geef het formulier een titel.';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(input.slug)) {
    return 'De link mag enkel kleine letters, cijfers en streepjes bevatten.';
  }
  if (!input.closes_at) return 'Kies een sluitingsdatum.';
  if (input.fields.length === 0) return 'Voeg minstens één vraag toe.';
  for (const [i, f] of input.fields.entries()) {
    if (!f.label.trim()) return `Vraag ${i + 1} heeft geen tekst.`;
    if ((f.type === 'choice' || f.type === 'checkboxes') && (f.options ?? []).filter((o) => o.trim()).length < 2) {
      return `Vraag ${i + 1} (“${f.label}”) heeft minstens 2 opties nodig.`;
    }
    if ((f.type === 'choice' || f.type === 'checkboxes')) {
      const opts = (f.options ?? []).map((o) => o.trim()).filter(Boolean);
      if (new Set(opts).size !== opts.length) return `Vraag ${i + 1} heeft dubbele opties.`;
    }
    if (f.type === 'scale' && (f.max ?? 0) <= (f.min ?? 0)) {
      return `Vraag ${i + 1}: de hoogste score moet groter zijn dan de laagste.`;
    }
  }
  return null;
}

/** Ruimt velden op vóór opslaan (lege opties weg, getallen begrensd). */
export function cleanFields(fields: FeedbackField[]): FeedbackField[] {
  return fields.map((f) => {
    const out: FeedbackField = { id: f.id, type: f.type, label: f.label.trim(), required: f.required };
    if (f.help?.trim()) out.help = f.help.trim();
    if (f.type === 'stars') out.max = Math.min(10, Math.max(3, Math.round(f.max ?? 5)));
    if (f.type === 'scale') {
      out.min = f.min === 1 ? 1 : 0;
      out.max = Math.min(100, Math.max(out.min + 1, Math.round(f.max ?? 10)));
      if (f.minLabel?.trim()) out.minLabel = f.minLabel.trim();
      if (f.maxLabel?.trim()) out.maxLabel = f.maxLabel.trim();
    }
    if (f.type === 'choice' || f.type === 'checkboxes') {
      out.options = (f.options ?? []).map((o) => o.trim()).filter(Boolean);
    }
    return out;
  });
}

/** Default sluitingsdatum: 14 dagen na het event (of vanaf vandaag), 23:59. */
export function defaultClosesAt(eventDate?: string | null): Date {
  const base = eventDate ? new Date(`${eventDate}T12:00:00`) : new Date();
  if (Number.isNaN(base.getTime()) || base.getTime() < Date.now()) base.setTime(Date.now());
  base.setDate(base.getDate() + 14);
  base.setHours(23, 59, 0, 0);
  return base;
}

/** Client-side validatie (de server controleert opnieuw). */
export function validateAnswer(field: FeedbackField, value: FeedbackAnswer | undefined): string | null {
  const empty =
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0);
  if (empty) return field.required ? 'Dit veld is verplicht.' : null;
  if (field.type === 'email' && typeof value === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    return 'Vul een geldig e-mailadres in.';
  }
  return null;
}

export async function copyFeedbackLink(slug: string) {
  const url = feedbackPublicUrl(slug);
  try {
    await navigator.clipboard.writeText(url);
    toast.success('Link gekopieerd', { description: url });
  } catch {
    toast.error('Kopiëren mislukt', { description: url });
  }
}
