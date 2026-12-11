import sharp from 'sharp';
import { foregroundMask } from '../core/color.ts';
import type { PhotoStore } from '../types.ts';

const EDGE = 768;

/** A one-pixel feather so the cut edge isn't a stair. */
function soften(alpha: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(alpha.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          sum += alpha[yy * width + xx]!;
          n++;
        }
      }
      out[y * width + x] = Math.round(sum / n);
    }
  }
  return out;
}

/**
 * A transparent PNG of the garment, or null when the photo has no plain background to remove.
 * Colors are the photo's own pixels: the mask only changes alpha.
 */
export async function makeCutout(image: Buffer): Promise<Buffer | null> {
  let decoded;
  try {
    decoded = await sharp(image)
      .rotate()
      .resize(EDGE, EDGE, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    return null;
  }
  const { width, height } = decoded.info;
  const alpha = foregroundMask({ data: decoded.data, width, height, channels: 4 });
  if (!alpha) return null;
  const soft = soften(alpha, width, height);
  const rgba = Buffer.from(decoded.data);
  for (let i = 0; i < soft.length; i++) rgba[i * 4 + 3] = soft[i]!;
  // Drop the empty margin so a shirt fills its slot instead of floating in a transparent frame.
  return sharp(rgba, { raw: { width, height, channels: 4 } }).trim({ threshold: 12 }).png().toBuffer();
}

/** Stores the JPEG and, when the background is plain, a PNG cutout beside it. A failed cutout still keeps the photo. */
export async function saveGarmentPhoto(
  photos: PhotoStore,
  itemId: number,
  image: Buffer,
): Promise<{ photo_pathname: string; cutout_pathname: string | null }> {
  const photo_pathname = await photos.put(itemId, image);
  try {
    const png = await makeCutout(image);
    if (!png) return { photo_pathname, cutout_pathname: null };
    return { photo_pathname, cutout_pathname: await photos.putCutout(itemId, png) };
  } catch {
    return { photo_pathname, cutout_pathname: null };
  }
}
