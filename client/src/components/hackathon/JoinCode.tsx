import React, { useState } from 'react';
import { Copy, QrCode as QrIcon, Share2 } from 'lucide-react';
import { api } from '@/lib/api';
import { HackathonView, JoinLink } from '@/lib/types';
import { formatDate } from '@/lib/utils';
import { Modal } from '@/components/project/Modal';
import { QrCode } from '@/components/QrCode';
import { Spinner } from '@/components/Loading';

/** For the team lead: a QR code, short code and link that let the whole team join by themselves */
export const JoinCode: React.FC<{ hackathon: HackathonView }> = ({ hackathon }) => {
  const [open, setOpen] = useState(false);
  // undefined while loading, null when there is no working code
  const [link, setLink] = useState<JoinLink | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<JoinLink | null>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      setLink(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  // Opening it makes a code straight away if there is none: that is what the button is for
  const show = () => {
    setOpen(true);
    setLink(undefined);
    void run(async () => (await api.joinLink(hackathon.id)) ?? api.createJoinLink(hackathon.id));
  };
  const copy = (text: string, done: string) =>
    navigator.clipboard.writeText(text).then(
      () => setNote(done),
      () => setNote(`Copy this: ${text}`)
    );
  const copyLink = () => {
    setNote(null);
    setError(null);
    void (async () => {
      try {
        const current = (await api.joinLink(hackathon.id)) ?? (await api.createJoinLink(hackathon.id));
        await copy(current.url, 'Link copied. Paste it in your team chat.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Please try again.');
      }
    })();
  };
  const share = (l: JoinLink) =>
    navigator
      .share({ title: `Join ${hackathon.teamName}`, text: `Join team ${hackathon.teamName} for ${hackathon.title} on Hackcrew`, url: l.url })
      .catch(() => undefined);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={show} className="btn btn-secondary flex-1">
          <QrIcon className="w-4 h-4" />
          Show QR code
        </button>
        <button type="button" onClick={copyLink} className="btn btn-secondary flex-1">
          <Copy className="w-4 h-4" />
          Copy join link
        </button>
      </div>
      {!open && (note || error) && (
        <p role="status" className={`text-xs break-words ${error ? 'text-danger' : 'text-ok'}`}>
          {error ?? note}
        </p>
      )}
      {open && (
        <Modal title={`Join ${hackathon.teamName}`} onClose={() => setOpen(false)}>
          <div className="px-6 py-6 text-center">
            {error && (
              <p role="alert" className="mb-4 px-4 py-3 rounded-lg bg-danger-soft text-danger text-sm">
                {error}
              </p>
            )}
            {link === undefined && !error && <Spinner label="Making a code…" />}
            {link && (
              <>
                <p className="text-sm text-ink-2">Teammates scan this with their phone's camera, or type the code on Hackcrew.</p>
                <QrCode text={link.url} label={`QR code to join ${hackathon.teamName}`} className="mt-4 mx-auto w-full max-w-64 rounded-2xl border border-rule" />
                <p className="mt-4 font-display text-3xl font-semibold tracking-widest tabular-nums" aria-label={`Code ${[...link.code].join(' ')}`}>
                  {link.code}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => copy(link.url, 'Link copied. Paste it in your team chat.')} className="btn btn-secondary">
                    <Copy className="w-4 h-4" />
                    Copy link
                  </button>
                  {'share' in navigator && (
                    <button type="button" onClick={() => share(link)} className="btn btn-secondary">
                      <Share2 className="w-4 h-4" />
                      Share
                    </button>
                  )}
                </div>
                <p className="mt-5 text-xs text-ink-3">
                  Anyone with this code can join and edit until {formatDate(link.expiresAt)}. It also stops working when you
                  remove someone from the team.
                </p>
              </>
            )}
            {link === null && <p className="text-sm text-ink-2">The code is off. Nobody can join with it any more.</p>}
            {/* Making a new code or turning it off */}
            {link !== undefined && (
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button type="button" disabled={busy} onClick={() => run(() => api.createJoinLink(hackathon.id))} className="btn btn-ghost text-sm">
                  Make a new code
                </button>
                {link && (
                  <button type="button" disabled={busy} onClick={() => run(() => api.deleteJoinLink(hackathon.id).then(() => null))} className="btn btn-ghost text-sm">
                    Turn off
                  </button>
                )}
              </div>
            )}
            <p role="status" className="mt-2 text-sm text-ok break-words">
              {note}
            </p>
          </div>
        </Modal>
      )}
    </>
  );
};
