/** Square "cover" crop of a w×h image: the largest centred square. */
export function coverSquare(w: number, h: number): { sx: number; sy: number; side: number } {
  const side = Math.min(w, h);
  return { sx: Math.floor((w - side) / 2), sy: Math.floor((h - side) / 2), side };
}

export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const AVATAR_MAX_BYTES = 1024 * 1024;

/**
 * Resizes a photo on the device to a `size`×`size` square (WebP, or JPEG where WebP encoding isn't
 * supported). Throws if the result is still over 1 MB or the file isn't a JPEG/PNG/WebP image.
 */
export async function resizeAvatar(file: Blob, size = 256): Promise<Blob> {
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.');
  const bitmap = await createImageBitmap(file);
  const { sx, sy, side } = coverSquare(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot resize images.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.85));
  let out = await encode('image/webp');
  if (!out || out.type !== 'image/webp') out = await encode('image/jpeg');
  if (!out) throw new Error('Could not process the image.');
  if (out.size > AVATAR_MAX_BYTES) throw new Error('The photo is too large even after resizing.');
  return out;
}
