import type { ReactNode } from 'react';
import { Nav } from '@/components/Nav';
import { authMode } from '@/lib/auth';
import { countDirty, requireAuth } from '@/lib/server';

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireAuth();
  const mode = authMode();
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Nav dirty={await countDirty()} canLock={mode === 'locked'} />
      <main id="main" className="main">
        {mode === 'open' && (
          <p className="notice">
            No passcode set, so anyone who can reach this server can open your closet. Set <code>OOTD_PASSCODE</code> to lock it.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
