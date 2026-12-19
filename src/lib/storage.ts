import 'server-only';
import { randomUUID } from 'node:crypto';
import { config, storageEnabled } from './config';

/** WhatsApp takes JPEG and PNG images up to 5 MB; Vercel caps a request at 4.5 MB. */
export const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png' } as const;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * Uploads an image to the public Supabase Storage bucket and returns its public https link (what
 * WhatsApp fetches when a template with an image header is sent). Plain REST: no SDK needed.
 */
export async function uploadPublicImage(file: File): Promise<string> {
  if (!storageEnabled())
    throw new Error('Image uploads aren’t set up. Paste an image link instead.');
  const ext = IMAGE_TYPES[file.type as keyof typeof IMAGE_TYPES];
  if (!ext) throw new Error('Upload a JPG or PNG image.');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('Use an image under 4 MB.');

  const base = config.SUPABASE_URL!.replace(/\/$/, '');
  const path = `daily/${randomUUID()}.${ext}`;
  const res = await fetch(`${base}/storage/v1/object/${config.SUPABASE_BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': file.type,
    },
    body: file,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    console.error('[storage] upload failed', res.status);
    throw new Error('The image couldn’t be uploaded. Try again, or paste an image link instead.');
  }
  return `${base}/storage/v1/object/public/${config.SUPABASE_BUCKET}/${path}`;
}
