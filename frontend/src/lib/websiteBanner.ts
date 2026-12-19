import { supabase } from '@/lib/supabase';

const BUCKET = 'ticket-images';
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function websiteBannerUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

/** Publieke banner voor de memory wall. Pad: banners/<eventId>/<tijd>.<ext> */
export async function uploadWebsiteBanner(eventId: string, file: File): Promise<string> {
  const ext = TYPES[file.type];
  if (!ext) throw new Error('Gebruik een JPG, PNG of WebP.');
  if (file.size > MAX_BYTES) throw new Error('De banner mag maximaal 8 MB zijn.');

  const path = `banners/${eventId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    cacheControl: '3600',
  });
  if (error) throw new Error(error.message);
  return path;
}
