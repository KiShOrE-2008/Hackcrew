import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CheckCircle2 } from 'lucide-react';
import { AuthShell } from '@/components/AuthShell';
import { Spinner } from '@/components/Loading';
import { api } from '@/lib/api';

/**
 * Where the links in Firebase's emails land (/auth-action?mode=…&oobCode=…, set as the custom action URL in the
 * Firebase console). Confirming an address waits for a click, because email scanners open links on their own and
 * would use the one-time code up; a reset shows Hackcrew's own new-password form.
 */
export default function AuthActionPage() {
  const [params] = useSearchParams();
  const mode = params.get('mode');
  const oobCode = params.get('oobCode') ?? '';
  if (!oobCode) {
    return (
      <AuthShell title="This link is incomplete">
        <p className="mt-3 text-ink-2">Open it again from the email, or ask for a new one from the sign-in page.</p>
      </AuthShell>
    );
  }
  if (mode === 'verifyEmail') return <ConfirmEmail oobCode={oobCode} />;
  if (mode === 'resetPassword') return <ResetPassword oobCode={oobCode} />;
  return (
    <AuthShell title="This link isn't supported">
      <p className="mt-3 text-ink-2">Hackcrew uses email links only to confirm your address and to reset your password.</p>
    </AuthShell>
  );
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Try again.');

function ConfirmEmail({ oobCode }: { oobCode: string }) {
  const [state, setState] = useState<'ready' | 'working' | 'done'>('ready');
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setState('working');
    setError(null);
    try {
      await api.firebaseAction({ mode: 'verifyEmail', oobCode });
      setState('done');
      window.dispatchEvent(new Event('profile-updated'));
    } catch (err) {
      setError(errorText(err));
      setState('ready');
    }
  };

  if (state === 'done') {
    return (
      <AuthShell title="Email confirmed">
        <p className="mt-3 flex items-center gap-2 text-ok">
          <CheckCircle2 className="w-5 h-5" /> Thanks. You can now reset your password by email if you ever forget it.
        </p>
        <Link to="/dashboard" className="btn btn-primary w-full h-11 mt-6">
          Go to your hackathons
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Confirm your email">
      <p className="mt-3 text-ink-2">One click, and this address is confirmed for your Hackcrew account.</p>
      {error && (
        <p role="alert" className="mt-6 px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
          {error} Sign in and use "Send the link again" at the top of the page.
        </p>
      )}
      <button type="button" onClick={confirm} disabled={state === 'working'} className="btn btn-primary w-full h-11 mt-6">
        {state === 'working' ? 'Confirming…' : 'Confirm my email'}
      </button>
    </AuthShell>
  );
}

function ResetPassword({ oobCode }: { oobCode: string }) {
  const navigate = useNavigate();
  const [account, setAccount] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Check the link first (without using it up), so an old one says so before anyone types a password
  useEffect(() => {
    api
      .firebaseAction({ mode: 'checkReset', oobCode })
      .then((r) => setAccount(r.email ?? ''))
      .catch((err) => setError(errorText(err)));
  }, [oobCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.firebaseAction({ mode: 'resetPassword', oobCode, newPassword: password });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  return (
    <AuthShell title="Choose a new password">
      <p className="mt-2 text-ink-2">
        {account ? `For ${account}. ` : ''}After this you are signed in here, and signed out everywhere else.
      </p>
      {error && (
        <p role="alert" className="mt-6 px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
          {error}{' '}
          <Link to="/forgot-password" className="underline font-medium">
            Ask for a new link
          </Link>
        </p>
      )}
      {account === null && !error && (
        <div className="mt-6">
          <Spinner label="Checking the link…" />
        </div>
      )}
      {account !== null && (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="firebase-reset-password" className="field-label">
              New password
            </label>
            <input
              id="firebase-reset-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field"
            />
            <p className="mt-1 text-xs text-ink-3">At least 8 characters.</p>
          </div>
          <button type="submit" className="btn btn-primary w-full h-11" disabled={saving}>
            {saving ? 'Saving…' : 'Save new password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
