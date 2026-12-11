'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { deleteItem, laundryDone, retireItem } from '@/lib/actions';
import { useToast } from './Toast';

export function ItemActions({ id, retired, canDelete, canWash }: { id: number; retired: boolean; canDelete: boolean; canWash: boolean }) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const toast = useToast();

  const run = (action: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const res = await action();
      toast({ message: res.ok ? done : (res.error ?? 'Something went wrong.') });
    });

  return (
    <div className="item-actions">
      <Link href={`/closet/${id}/edit`} className="btn btn-ink">
        Edit
      </Link>
      {canWash && (
        <button type="button" className="btn" disabled={pending} onClick={() => run(() => laundryDone([id]), 'Marked as washed.')}>
          Laundry done
        </button>
      )}
      <button
        type="button"
        className="text-btn"
        disabled={pending}
        onClick={() => run(() => retireItem(id, !retired), retired ? 'Back in rotation.' : 'Retired. It stays in your history.')}
      >
        {retired ? 'Return to rotation' : 'Retire'}
      </button>
      {canDelete &&
        (confirming ? (
          <>
            <button type="button" className="text-btn danger" disabled={pending} onClick={() => run(() => deleteItem(id), 'Deleted.')}>
              Delete permanently
            </button>
            <button type="button" className="text-btn" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" className="text-btn" onClick={() => setConfirming(true)}>
            Delete
          </button>
        ))}
    </div>
  );
}
