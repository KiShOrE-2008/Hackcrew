import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { HackathonView } from '@/lib/types';
import { Menu } from '@/components/ui/Menu';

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
        <Menu
          id="copy-team"
          label="Reuse a team"
          value={from}
          onChange={setFrom}
          options={[{ value: '', label: 'Choose a hackathon' }, ...others.map((h) => ({ value: h.id, label: `${h.title} (${h.operatives.length} people)` }))]}
          className="min-w-0 flex-1"
        />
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
