import type { RawImage } from '@ootd/core/color.ts';

const SAVE_MAX = 1600; // longest side uploaded; the photo store downscales again to 1024 and strips metadata
const ANALYSIS_MAX = 512; // what extractPalette reads: plenty for color, ~30 ms

/** An upright photo, held three ways: shown and uploaded (canvas), sampled by the tools (pixels), measured (analysis). */
export interface Photo {
  canvas: HTMLCanvasElement;
  pixels: ImageData;
  analysis: RawImage;
}

type Rect = { x: number; y: number; w: number; h: number };

function drawScaled(src: CanvasImageSource, r: Rect, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(r.w, r.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(r.w * scale));
  canvas.height = Math.max(1, Math.round(r.h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function toPhoto(src: CanvasImageSource, crop: Rect): Photo {
  const canvas = drawScaled(src, crop, SAVE_MAX);
  const small = drawScaled(canvas, { x: 0, y: 0, w: canvas.width, h: canvas.height }, ANALYSIS_MAX);
  const id = small.getContext('2d')!.getImageData(0, 0, small.width, small.height);
  return {
    canvas,
    pixels: canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height),
    analysis: { data: id.data, width: id.width, height: id.height, channels: 4 },
  };
}

/** The centered crop of a w×h frame at `aspect` (width/height): what a viewfinder with object-fit: cover shows. */
export function coverCrop(w: number, h: number, aspect: number): Rect {
  return w / h > aspect ? { x: (w - h * aspect) / 2, y: 0, w: h * aspect, h } : { x: 0, y: (h - w / aspect) / 2, w, h: w / aspect };
}

const UNREADABLE =
  'This browser can’t open that photo. iPhone HEIC photos often can’t be opened outside Safari: save it as JPEG, or take the photo here with the camera.';

/** Decodes a photo file upright (EXIF orientation applied). Throws a human message for formats the browser can't read. */
export async function decodeFile(file: Blob): Promise<Photo> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (bitmap) {
    try {
      return toPhoto(bitmap, { x: 0, y: 0, w: bitmap.width, h: bitmap.height });
    } finally {
      bitmap.close();
    }
  }
  // Older Safari rejects the options bag; an <img> decodes whatever the browser can display, upright too.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return toPhoto(img, { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight });
  } catch {
    throw new Error(UNREADABLE);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const jpegBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The photo couldn’t be prepared for upload. Try again.'))), 'image/jpeg', 0.85),
  );
