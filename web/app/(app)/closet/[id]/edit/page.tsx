import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import * as repo from '@ootd/core/repo.ts';
import { ChevronLeft } from '@/components/icons';
import { ScanFlow } from '@/components/scan/ScanFlow';
import { capitalize } from '@/lib/piece';
import { getDb, getSettings, requireAuth } from '@/lib/server';

export const metadata: Metadata = { title: 'Edit' };

export default async function EditItemPage({ params }: PageProps<'/closet/[id]/edit'>) {
  await requireAuth();
  const { id } = await params;
  const [db, settings] = await Promise.all([getDb(), getSettings()]);
  const item = /^\d{1,9}$/.test(id) ? await repo.getItem(db, Number(id)) : null;
  if (!item) notFound();
  const { name, category, subcategory, pattern, formality, warmth, seasons, wears_before_wash, notes, palette, photo_pathname } = item;
  return (
    <>
      <Link href={`/closet/${item.id}`} className="back">
        <ChevronLeft />
        {capitalize(name)}
      </Link>
      <ScanFlow
        settings={settings}
        item={{ id: item.id, name, category, subcategory, pattern, formality, warmth, seasons, wears_before_wash, notes, palette, photo: photo_pathname ? `/photo/${photo_pathname}` : null }}
      />
    </>
  );
}
