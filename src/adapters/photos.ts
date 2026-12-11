import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import * as blob from '@vercel/blob';
import sharp from 'sharp';
import { extractPalette } from '../core/color.ts';
import type { PaletteResult } from '../core/color.ts';
import { ootdHome } from '../core/paths.ts';
import type { PhotoStore } from '../types.ts';

const LINK_TTL_MS = 60 * 60 * 1000;

/** Measures a garment photo's colors (background removed, auto white balance). 512px is plenty for color and fast. */
export async function measurePhoto(image: Buffer): Promise<PaletteResult> {
  let raw;
  try {
    raw = await sharp(image).autoOrient().resize(512, 512, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  } catch (err) {
    throw new Error(`Not a readable image (use JPEG, PNG, WebP, AVIF, GIF or TIFF): ${(err as Error).message}`);
  }
  return extractPalette({ data: raw.data, width: raw.info.width, height: raw.info.height, channels: 4 });
}

/** Longest side 1024px (never enlarged), EXIF-rotated, JPEG q80, all metadata (GPS included) stripped. */
export async function downscale(image: Buffer): Promise<Buffer> {
  try {
    return await sharp(image)
      .autoOrient()
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }) // transparent cut-outs would otherwise turn black in JPEG
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer(); // sharp drops EXIF/ICC/XMP unless asked to keep them
  } catch (err) {
    throw new Error(`Not a readable image (use JPEG, PNG, WebP, AVIF, GIF or TIFF): ${(err as Error).message}`);
  }
}

const newPathname = (itemId: number, ext: 'jpg' | 'png') => `items/${itemId}-${randomBytes(4).toString('hex')}.${ext}`;

export function openPhotoStore(env: NodeJS.ProcessEnv = process.env): PhotoStore {
  // Namespaced so a project's generic BLOB_READ_WRITE_TOKEN never sends the owner's photos to someone else's store.
  const token = env.OOTD_BLOB_READ_WRITE_TOKEN;
  if (token) {
    return {
      kind: 'blob',
      async put(itemId, image) {
        const data = await downscale(image);
        const result = await blob.put(newPathname(itemId, 'jpg'), data, { access: 'private', contentType: 'image/jpeg', token });
        return result.pathname;
      },
      async putCutout(itemId, png) {
        const result = await blob.put(newPathname(itemId, 'png'), png, { access: 'private', contentType: 'image/png', token });
        return result.pathname;
      },
      // Private blobs need auth to read, so hand out a presigned GET URL scoped to this one blob.
      async link(pathname) {
        const signed = await blob.issueSignedToken({ token, pathname, operations: ['get'], validUntil: Date.now() + LINK_TTL_MS });
        return (await blob.presignUrl(signed, { operation: 'get', pathname, access: 'private' })).presignedUrl;
      },
      async read(pathname) {
        const res = await blob.get(pathname, { access: 'private', token });
        if (!res || res.statusCode !== 200) return null;
        return Buffer.from(await new Response(res.stream).arrayBuffer());
      },
      async remove(pathname) {
        await blob.del(pathname, { token });
      },
    };
  }

  const dir = resolve(ootdHome(env), 'photos');
  const file = (pathname: string) => {
    const path = resolve(dir, pathname);
    if (!path.startsWith(dir + sep)) throw new Error(`Bad photo pathname: ${pathname}`);
    return path;
  };
  return {
    kind: 'local',
    async put(itemId, image) {
      const data = await downscale(image);
      const pathname = newPathname(itemId, 'jpg');
      await mkdir(dirname(file(pathname)), { recursive: true });
      await writeFile(file(pathname), data);
      return pathname;
    },
    async putCutout(itemId, png) {
      const pathname = newPathname(itemId, 'png');
      await mkdir(dirname(file(pathname)), { recursive: true });
      await writeFile(file(pathname), png);
      return pathname;
    },
    async link(pathname) {
      return file(pathname);
    },
    async read(pathname) {
      return readFile(file(pathname)).catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return null;
        throw err;
      });
    },
    async remove(pathname) {
      await rm(file(pathname), { force: true });
    },
  };
}
