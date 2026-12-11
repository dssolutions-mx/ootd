import type { Metadata } from 'next';
import { requireAuth } from '@/lib/server';

export const metadata: Metadata = { title: 'Scan' };

// Placeholder: the photo scan flow is being built separately.
export default async function ScanPage() {
  await requireAuth();
  return (
    <div className="message">
      <h1 className="title">Scan</h1>
      <p className="lede">Photographing pieces from here is on its way. Until then, add them with the CLI or your agent:</p>
      <pre className="code">ootd add --data &apos;{'{"name":"navy oxford shirt","category":"top",…}'}&apos; --photo shirt.jpg</pre>
    </div>
  );
}
