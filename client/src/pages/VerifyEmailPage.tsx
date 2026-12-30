import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuthShell } from '@/components/AuthShell';
import { api } from '@/lib/api';

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  // Moving to a new address waits for a click: email scanners open links on their own
  const change = searchParams.has('change');
  const [confirmed, setConfirmed] = useState(false);
  const [state, setState] = useState<'checking' | 'done' | 'failed'>(token ? 'checking' : 'failed');
  const [message, setMessage] = useState(token ? '' : 'This link is missing its code. Open it again from the email.');
  const started = useRef(false);

  useEffect(() => {
    // The token is single use, so make sure a re-render (or React's development double run) sends it only once
    if (!token || started.current || (change && !confirmed)) return;
    started.current = true;
    api
      .verifyEmail(token)
      .then(() => setState('done'))
      .catch((err) => {
        setState('failed');
        setMessage(err instanceof Error ? err.message : 'This link did not work.');
      });
  }, [token, change, confirmed]);

  if (change && !confirmed && token) {
    return (
      <AuthShell title="Confirm your new email">
        <p className="mt-2 text-ink-2">After this you sign in with the address this link was sent to.</p>
        <button type="button" onClick={() => setConfirmed(true)} className="btn btn-primary w-full h-11 mt-6">
          Use this address
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={state === 'done' ? 'Email confirmed' : state === 'failed' ? 'Link did not work' : 'Confirming…'}>
      <p className="mt-2 text-ink-2" role={state === 'failed' ? 'alert' : 'status'}>
        {state === 'done'
          ? change
            ? 'Your account now uses this email address.'
            : 'Thanks. Your email address is confirmed, so you can reset your password if you ever forget it.'
          : state === 'failed'
            ? message
            : 'Checking your link.'}
      </p>
      {state !== 'checking' && (
        <Link to="/dashboard" className="btn btn-primary mt-6">
          Go to your hackathons
        </Link>
      )}
    </AuthShell>
  );
}
