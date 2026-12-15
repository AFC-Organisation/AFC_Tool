export type FeedbackFieldType =
  | 'stars'
  | 'scale'
  | 'short_text'
  | 'long_text'
  | 'choice'
  | 'checkboxes'
  | 'email';

export interface FeedbackField {
  id: string;
  type: FeedbackFieldType;
  label: string;
  help?: string;
  required: boolean;
  /** stars: aantal sterren (3–10). scale: hoogste score (bv. 10). */
  max?: number;
  /** scale: laagste score (0 of 1). */
  min?: number;
  /** scale: uitleg bij laagste/hoogste score. */
  minLabel?: string;
  maxLabel?: string;
  /** choice / checkboxes */
  options?: string[];
}

export interface FeedbackForm {
  id: string;
  slug: string;
  titel: string;
  beschrijving: string | null;
  event_id: string | null;
  fields: FeedbackField[];
  is_active: boolean;
  closes_at: string;
  bedankt_tekst: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export type FeedbackFormInput = Pick<
  FeedbackForm,
  'slug' | 'titel' | 'beschrijving' | 'event_id' | 'fields' | 'is_active' | 'closes_at' | 'bedankt_tekst'
>;

export type FeedbackAnswer = string | number | string[];

export interface FeedbackResponse {
  id: string;
  form_id: string;
  answers: Record<string, FeedbackAnswer>;
  submitted_at: string;
}

export type PublicFeedbackForm =
  | { status: 'not_found' }
  | {
      status: 'closed';
      form: { titel: string; event_titel: string | null; closes_at: string };
    }
  | {
      status: 'open';
      form: {
        slug: string;
        titel: string;
        beschrijving: string | null;
        event_titel: string | null;
        fields: FeedbackField[];
        closes_at: string;
        bedankt_tekst: string | null;
      };
    };

export type FeedbackFormStatus = 'concept' | 'open' | 'gesloten';
