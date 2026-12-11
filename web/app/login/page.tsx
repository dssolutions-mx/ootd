import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/LoginForm';
import { authMode, safeNext } from '@/lib/auth';
import { isAuthed } from '@/lib/server';

export const metadata: Metadata = { title: 'Unlock' };

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { next } = await searchParams;
  if (authMode() !== 'locked' || (await isAuthed())) redirect(safeNext(next));
  return (
    <main className="gate">
      <div className="gate-inner">
        <p className="wordmark">ootd</p>
        <p className="lede">Enter your passcode to open your closet.</p>
        <LoginForm next={safeNext(next)} />
      </div>
    </main>
  );
}
