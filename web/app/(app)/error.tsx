'use client';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="message" role="alert">
      <h1 className="title">Couldn’t open your closet.</h1>
      <p className="lede">{error.message || 'The server ran into a problem.'}</p>
      <p className="muted small">If you just set things up, run ootd init first. If the CLI is running against the same local database, wait for it to finish.</p>
      <p className="actions">
        <button type="button" className="btn btn-ink" onClick={reset}>
          Try again
        </button>
      </p>
    </div>
  );
}
