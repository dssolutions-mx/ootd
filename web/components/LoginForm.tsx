'use client';
import { useActionState } from 'react';
import { login } from '@/lib/actions';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action} className="gate-inner" style={{ gap: '1rem' }}>
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="passcode">Passcode</label>
        <input
          id="passcode"
          name="passcode"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          aria-invalid={state?.error ? true : undefined}
          aria-describedby={state?.error ? 'passcode-error' : undefined}
        />
        {state?.error && (
          <p id="passcode-error" className="error-text" role="alert">
            {state.error}
          </p>
        )}
      </div>
      <button type="submit" className="btn btn-ink" disabled={pending}>
        {pending ? 'Checking…' : 'Unlock'}
      </button>
    </form>
  );
}
