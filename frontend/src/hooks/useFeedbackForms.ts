import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { cleanFields } from '@/lib/feedback';
import type {
  FeedbackAnswer,
  FeedbackForm,
  FeedbackFormInput,
  FeedbackResponse,
  PublicFeedbackForm,
} from '@/types/feedback';

export type FeedbackFormWithCount = FeedbackForm & {
  response_count: number;
  event_titel: string | null;
};

type FormRow = FeedbackForm & {
  feedback_responses?: { count: number }[];
  events?: { titel: string } | null;
};

function friendlyError(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : (err as { message?: string })?.message;
  if (!message) return fallback;
  if (message.includes('feedback_forms_slug_unique') || message.includes('duplicate key')) {
    return 'Deze link (slug) wordt al gebruikt door een ander formulier.';
  }
  if (message.includes('relation') && message.includes('does not exist')) {
    return 'De feedbacktabellen bestaan nog niet. Run supabase/migration_ticketing_mailing_feedback.sql.';
  }
  return message;
}

/** Alle (niet-verwijderde) formulieren met aantal antwoorden. */
export function useFeedbackForms() {
  const [forms, setForms] = useState<FeedbackFormWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: qError } = await supabase
      .from('feedback_forms')
      .select('*, feedback_responses(count), events(titel)')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    if (qError) {
      setError(friendlyError(qError, 'Formulieren laden mislukt'));
      setForms([]);
    } else {
      setForms(
        ((data as FormRow[]) ?? []).map(({ feedback_responses, events, ...form }) => ({
          ...form,
          response_count: feedback_responses?.[0]?.count ?? 0,
          event_titel: events?.titel ?? null,
        })),
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { forms, loading, error, refetch };
}

/** Actieve formulieren waarvan de sluitingsdatum nog niet voorbij is (voor de QR-generator). */
export function useOpenFeedbackForms(enabled = true) {
  const [forms, setForms] = useState<FeedbackForm[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    const { data, error: qError } = await supabase
      .from('feedback_forms')
      .select('*')
      .is('deleted_at', null)
      .eq('is_active', true)
      .gt('closes_at', new Date().toISOString())
      .order('closes_at', { ascending: true });
    if (qError) setError(friendlyError(qError, 'Formulieren laden mislukt'));
    setForms((data as FeedbackForm[]) ?? []);
    setLoading(false);
  }, [enabled]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { forms, loading, error, refetch };
}

export async function fetchFeedbackForm(id: string): Promise<FeedbackForm | null> {
  const { data, error } = await supabase
    .from('feedback_forms')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error(friendlyError(error, 'Formulier laden mislukt'));
  return data as FeedbackForm | null;
}

export async function saveFeedbackForm(
  id: string | null,
  input: FeedbackFormInput,
): Promise<FeedbackForm> {
  const payload = { ...input, fields: cleanFields(input.fields) };
  if (id) {
    const { data, error } = await supabase
      .from('feedback_forms')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(friendlyError(error, 'Opslaan mislukt'));
    return data as FeedbackForm;
  }
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('feedback_forms')
    .insert({ ...payload, created_by: auth.user?.id ?? null })
    .select()
    .single();
  if (error) throw new Error(friendlyError(error, 'Opslaan mislukt'));
  return data as FeedbackForm;
}

export async function patchFeedbackForm(
  id: string,
  patch: Partial<Pick<FeedbackForm, 'is_active' | 'closes_at'>>,
) {
  const { error } = await supabase
    .from('feedback_forms')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(friendlyError(error, 'Bijwerken mislukt'));
}

/** Soft delete; de slug wordt vrijgegeven zodat hij opnieuw gebruikt kan worden. */
export async function deleteFeedbackForm(form: Pick<FeedbackForm, 'id' | 'slug'>) {
  const { error } = await supabase
    .from('feedback_forms')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
      slug: `${form.slug}-verwijderd-${Date.now().toString(36)}`,
    })
    .eq('id', form.id);
  if (error) throw new Error(friendlyError(error, 'Verwijderen mislukt'));
}

export async function isSlugAvailable(slug: string, ownId: string | null): Promise<boolean> {
  let query = supabase.from('feedback_forms').select('id').eq('slug', slug);
  if (ownId) query = query.neq('id', ownId);
  const { data } = await query.limit(1);
  return !data?.length;
}

export function useFeedbackResponses(formId: string | undefined) {
  const [responses, setResponses] = useState<FeedbackResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!formId) return;
    setLoading(true);
    const { data, error: qError } = await supabase
      .from('feedback_responses')
      .select('*')
      .eq('form_id', formId)
      .order('submitted_at', { ascending: false });
    if (qError) setError(friendlyError(qError, 'Antwoorden laden mislukt'));
    setResponses((data as FeedbackResponse[]) ?? []);
    setLoading(false);
  }, [formId]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { responses, loading, error, refetch };
}

export async function deleteFeedbackResponse(id: string) {
  const { error } = await supabase.from('feedback_responses').delete().eq('id', id);
  if (error) throw new Error(friendlyError(error, 'Verwijderen mislukt'));
}

// ─── Publiek ──────────────────────────────────────────────────────────────────

export async function fetchPublicFeedbackForm(slug: string): Promise<PublicFeedbackForm> {
  const { data, error } = await supabase.rpc('get_public_feedback_form', { p_slug: slug });
  if (error) throw new Error(error.message);
  return (data as PublicFeedbackForm) ?? { status: 'not_found' };
}

export async function submitFeedback(slug: string, answers: Record<string, FeedbackAnswer>) {
  const { error } = await supabase.rpc('submit_feedback_response', {
    p_slug: slug,
    p_answers: answers,
  });
  if (error) {
    throw new Error(error.message.replace(/^.*ERROR:\s*/i, '').split('\n')[0] || 'Indienen mislukt.');
  }
}
