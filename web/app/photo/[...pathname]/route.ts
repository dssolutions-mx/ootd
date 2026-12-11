import { getPhotos, isAuthed } from '@/lib/server';

// Pathnames are random per upload (items/<id>-<hex>.jpg), so a URL's bytes never change: cache them for a year, privately.
const PATHNAME = /^items\/[\w-]+\.(jpg|png)$/; // the store's own layout; anything else is not a photo

export async function GET(_request: Request, ctx: RouteContext<'/photo/[...pathname]'>) {
  if (!(await isAuthed())) return new Response(null, { status: 401 });
  const pathname = (await ctx.params).pathname.join('/');
  if (!PATHNAME.test(pathname)) return new Response(null, { status: 404 });
  const bytes = await getPhotos().read(pathname);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': pathname.endsWith('.png') ? 'image/png' : 'image/jpeg',
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
}
