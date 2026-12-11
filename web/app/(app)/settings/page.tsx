import type { Metadata } from 'next';
import { logout } from '@/lib/actions';
import { authMode } from '@/lib/auth';
import { requireAuth } from '@/lib/server';

export const metadata: Metadata = { title: 'Settings' };

// Placeholder: editing settings is being built separately. Keep the lock button when replacing this page.
export default async function SettingsPage() {
  await requireAuth();
  return (
    <div className="message">
      <h1 className="title">Settings</h1>
      <p className="lede">
        Your city, weekly routine and wash limits will be editable here. For now, use <code>ootd settings set</code>.
      </p>
      {authMode() === 'locked' && (
        <form action={logout} className="actions">
          <button type="submit" className="btn">
            Lock this device
          </button>
        </form>
      )}
    </div>
  );
}
