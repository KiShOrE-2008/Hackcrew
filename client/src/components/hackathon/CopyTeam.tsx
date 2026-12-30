import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { HackathonView } from '@/lib/types';

/** Invite everyone from one of your other hackathons in one go */
export const CopyTeam: React.FC<{ hackathonId: string; onCopied: (h: HackathonView) => void }> = ({ hackathonId, onCopied }) => {
  const [others, setOthers] = useState<HackathonView[]>([]);
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    api
      .listHackathons()
      .then((list) => setOthers(list.filter((h) => h.id !== hackathonId && h.operatives.length > 1)))
      .catch(() => undefined);
  }, [hackathonId]);

  if (!others.length) return null;

  const copy = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { hackathon, added } = await api.copyTeam(hackathonId, from);
      onCopied(hackathon);
      setMessage(added ? `Invited ${added} ${added === 1 ? 'person' : 'people'}.` : 'Everyone from that team is already here.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-surface border border-rule rounded-2xl px-5 py-4">
      <label htmlFor="copy-team" className="field-label">
        Reuse a team
      </label>
      <div className="flex gap-2">
        <select id="copy-team" value={from} onChange={(e) => setFrom(e.target.value)} className="field min-w-0 flex-1">
          <option value="">Choose a hackathon</option>
          {others.map((h) => (
            <option key={h.id} value={h.id}>
              {h.title} ({h.operatives.length} people)
            </option>
          ))}
        </select>
        <button type="button" onClick={copy} disabled={!from || busy} className="btn btn-secondary">
          {busy ? 'Inviting…' : 'Invite all'}
        </button>
      </div>
      {message && (
        <p role="status" className="mt-2 text-xs text-ink-2">
          {message}
        </p>
      )}
    </div>
  );
};
