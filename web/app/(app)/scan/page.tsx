import type { Metadata } from 'next';
import { ScanFlow } from '@/components/scan/ScanFlow';
import { getSettings, requireAuth } from '@/lib/server';

export const metadata: Metadata = { title: 'Scan' };

export default async function ScanPage() {
  await requireAuth();
  return <ScanFlow settings={await getSettings()} />;
}
