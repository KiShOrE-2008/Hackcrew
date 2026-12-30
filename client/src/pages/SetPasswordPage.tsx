import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, safeNextPath } from '@/lib/api';

import { AuthShell } from '@/components/AuthShell';
import { PasswordField, PasswordStrength } from '@/components/PasswordFields';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Please try again.');

/** The step after a first Google or GitHub sign-in: choose a password before using the app */
export default function SetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError('The two passwords do not match.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.changePassword(undefined, password);
      navigate(safeNextPath(searchParams.get('next')) ?? '/dashboard', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  const signOut = async () => {
    try {
      await api.logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <AuthShell title="Set your password">
      <p className="mt-2 text-sm text-ink-2">With a password you can also sign in using your email or username.</p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        {error && (
          <p role="alert" className="px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
            {error}
          </p>
        )}
        <PasswordField id="new-password" label="New password" autoComplete="new-password" minLength={8} value={password} onChange={setPassword} />
        <PasswordStrength value={password} />
        <PasswordField id="confirm-password" label="Confirm password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={setConfirmPassword} />
        <button type="submit" disabled={saving} className="btn btn-primary w-full h-11">
          {saving ? 'Saving…' : 'Set password'}
        </button>
      </form>
      <button onClick={signOut} className="tap-area mt-6 text-sm text-accent hover:underline cursor-pointer rounded">
        Sign out
      </button>
    </AuthShell>
  );
}
