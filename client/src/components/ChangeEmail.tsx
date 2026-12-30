import React, { useState } from 'react';
import { api, type CurrentUser } from '@/lib/api';
import { PasswordField } from './PasswordFields';

/** Moves the account to another address, once a link sent there is confirmed */
export const ChangeEmail: React.FC<{ user: CurrentUser }> = ({ user }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.changeEmail(email.trim(), user.hasPassword ? password : undefined);
      setSentTo(email.trim());
      setEmail('');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="email-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <h2 id="email-heading" className="font-display text-lg font-semibold">
        Email address
      </h2>
      <p className="mt-2 text-sm text-ink-2 break-words">You sign in with {user.email}.</p>
      {!user.canChangeEmail ? (
        <p className="mt-2 text-sm text-ink-3">Changing it needs email sending, which is not set up on this site yet.</p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          {error && (
            <p role="alert" className="px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
              {error}
            </p>
          )}
          {sentTo && (
            <p role="status" className="px-4 py-3 rounded-lg bg-ok-soft text-ok text-sm break-words">
              Open the link we sent to {sentTo} to finish. Until then nothing changes.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="new-email" className="field-label">
                New email address
              </label>
              <input id="new-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field" />
            </div>
            {user.hasPassword && (
              <PasswordField id="email-password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} />
            )}
          </div>
          <button type="submit" className="btn btn-secondary" disabled={busy}>
            {busy ? 'Sending…' : 'Change email'}
          </button>
        </form>
      )}
    </section>
  );
};
