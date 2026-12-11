import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { authMode, MIN_PASSCODE_LENGTH } from '@/lib/auth';

export const metadata: Metadata = { title: 'Set up' };

/** Shown instead of the app when it runs in production without a passcode. */
export default async function SetupPage() {
  await connection(); // decided by the server's environment at request time, not at build time
  if (authMode() !== 'unconfigured') redirect('/');
  return (
    <main className="gate">
      <div className="gate-inner">
        <p className="wordmark">ootd</p>
        <h1 className="title">One step before your closet opens.</h1>
        <p className="lede">
          This app holds your clothes, photos and wear history, so it won’t run on the open internet without a passcode. Add one as an
          environment variable and redeploy (or restart the server).
        </p>
        <pre className="code">OOTD_PASSCODE=pick-something-long</pre>
        <p className="muted small">
          {process.env.OOTD_PASSCODE
            ? `The passcode that's set is too short. Use at least ${MIN_PASSCODE_LENGTH} characters: a few unrelated words work well.`
            : `Use at least ${MIN_PASSCODE_LENGTH} characters: a few unrelated words work well.`}
        </p>
        <p className="muted small">
          The data comes from the same place as the ootd CLI: <code>OOTD_DATABASE_URL</code> (or <code>DATABASE_URL</code>) for
          Postgres and <code>OOTD_BLOB_READ_WRITE_TOKEN</code> (or <code>BLOB_READ_WRITE_TOKEN</code>) for photos. Changing the
          passcode later signs out every device.
        </p>
      </div>
    </main>
  );
}
