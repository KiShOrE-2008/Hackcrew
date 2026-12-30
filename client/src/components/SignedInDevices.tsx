import React, { useEffect, useState } from 'react';
import { api, type SignedInDevice } from '@/lib/api';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Where the account is signed in, with a button to end each of the others */
export const SignedInDevices: React.FC = () => {
  const [devices, setDevices] = useState<SignedInDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const failed = (err: unknown) => setError(err instanceof Error ? err.message : 'Please try again.');
  useEffect(() => {
    api.sessions().then(setDevices).catch(failed);
  }, []);

  const end = async (id: string) => {
    setError(null);
    try {
      await api.endSession(id);
      setDevices((list) => list?.filter((d) => d.id !== id) ?? null);
    } catch (err) {
      failed(err);
    }
  };

  return (
    <>
      {error && (
        <p role="alert" className="mt-3 px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
          {error}
        </p>
      )}
      <ul aria-label="Signed-in devices" className="mt-3 divide-y divide-rule">
        {devices?.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium break-words">{d.device}</p>
              <p className="text-xs text-ink-3">{d.current ? 'This device' : `Last used ${when(d.lastSeenAt)}`}</p>
            </div>
            {!d.current && (
              <button type="button" onClick={() => end(d.id)} className="btn btn-secondary shrink-0" aria-label={`Sign out ${d.device}`}>
                Sign out
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
};
