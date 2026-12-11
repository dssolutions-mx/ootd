import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAuth } from '@/lib/server';

export const metadata: Metadata = { title: 'Edit' };

// Placeholder: editing is part of the scan/edit flow, built separately.
export default async function EditItemPage({ params }: PageProps<'/closet/[id]/edit'>) {
  await requireAuth();
  const { id } = await params;
  return (
    <div className="message">
      <h1 className="title">Edit</h1>
      <p className="lede">
        Editing pieces here is on its way. For now, use <code>ootd edit {/^\d+$/.test(id) ? id : '<id>'} --data &apos;…&apos;</code>.
      </p>
      <p className="actions">
        <Link href={/^\d+$/.test(id) ? `/closet/${id}` : '/closet'} className="btn">
          Back to the piece
        </Link>
      </p>
    </div>
  );
}
