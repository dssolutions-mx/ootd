import type { Metadata } from 'next';
import { requireAuth } from '@/lib/server';

export const metadata: Metadata = { title: 'Insights' };

// Placeholder: wear stats are being built separately.
export default async function InsightsPage() {
  await requireAuth();
  return (
    <div className="message">
      <h1 className="title">Insights</h1>
      <p className="lede">What you wear most, what you’ve forgotten, and what’s waiting for the wash. Coming soon. For now, run <code>ootd report</code>.</p>
    </div>
  );
}
