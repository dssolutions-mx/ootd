import * as repo from '@ootd/core/repo.ts';
import { getDb, getSettings, getToday, isAuthed } from '@/lib/server';

/** Everything the owner has told ootd, as one JSON file: items (retired too), every outfit, and the settings in effect. */
export async function GET() {
  if (!(await isAuthed())) return new Response(null, { status: 401 });
  const db = await getDb();
  const [items, outfits, settings, today] = await Promise.all([repo.listItems(db, { status: 'all' }), repo.listOutfits(db), getSettings(), getToday()]);
  const body = JSON.stringify({ exported_at: new Date().toISOString(), items, outfits, settings }, null, 2);
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="ootd-export-${today}.json"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
