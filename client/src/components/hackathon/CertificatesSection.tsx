import React, { useEffect, useRef, useState } from 'react';
import { Award, ExternalLink, Link2, Trash2, Upload } from 'lucide-react';
import { upload } from '@vercel/blob/client';
import { api } from '@/lib/api';
import { CertificateView } from '@/lib/types';

const MAX_BYTES = 10 * 1024 * 1024;

/** Inside the result: each teammate keeps their own certificates here, as a file or a link */
export const CertificatesSection: React.FC<{ hackathonId: string; userId: string | null }> = ({ hackathonId, userId }) => {
  const [list, setList] = useState<CertificateView[] | null>(null);
  const [uploads, setUploads] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const [onProfile, setOnProfile] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    api
      .certificates(hackathonId)
      .then((r) => {
        if (!live) return;
        setList(r.certificates);
        setUploads(r.uploads);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [hackathonId]);

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };
  const added = (c: CertificateView) => {
    setList((l) => [...(l ?? []), c]);
    setAdding(false);
    setName('');
    setLink('');
  };
  const title = name.trim() || 'Certificate';

  const addFile = (file: File) =>
    run('Uploading…', async () => {
      if (input.current) input.current.value = '';
      if (file.size > MAX_BYTES) throw new Error('Files can be up to 10 MB.');
      const safeName = file.name.replace(/[^\w.-]+/g, '-').slice(-80) || 'certificate';
      const blob = await upload(`certificates/${hackathonId}/${userId}/${safeName}`, file, {
        access: 'private',
        handleUploadUrl: '/api/certificates/upload',
        clientPayload: JSON.stringify({ hackathonId }),
      });
      added(await api.addCertificate(hackathonId, { name: title, onProfile, file: { url: blob.url, pathname: blob.pathname } }));
    });

  return (
    <div className="mt-5 border-t border-rule pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Certificates</h3>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="btn btn-secondary text-sm py-1.5">
            <Award className="w-4 h-4" />
            Add yours
          </button>
        )}
      </div>

      {/* Its room is kept while loading, so what is below does not move */}
      {!list?.length && !adding && (
        <p className={`mt-1 text-sm text-ink-3 ${list ? '' : 'invisible'}`}>Keep your certificate here and show it on your profile.</p>
      )}
      {list && list.length > 0 && (
        <ul className="mt-2 divide-y divide-rule">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <div className="min-w-0 flex-1 basis-40">
                <a href={c.href} target="_blank" rel="noopener noreferrer" className="tap-area inline-flex max-w-full items-center gap-1 text-accent hover:underline">
                  <span className="truncate">{c.name}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
                <p className="text-xs text-ink-3">{c.mine ? 'Yours' : c.personName}</p>
              </div>
              {c.mine && (
                <>
                  <label className="tap inline-flex items-center gap-2 text-xs text-ink-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={c.onProfile}
                      disabled={busy !== null}
                      onChange={(e) => {
                        const next = e.target.checked;
                        void run('Saving…', async () => {
                          await api.showCertificate(c.id, next);
                          setList((l) => (l ?? []).map((x) => (x.id === c.id ? { ...x, onProfile: next } : x)));
                        });
                      }}
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                    On my profile
                  </label>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      confirm(`Remove "${c.name}"?`) &&
                      void run('Removing…', async () => {
                        await api.deleteCertificate(c.id);
                        setList((l) => (l ?? []).filter((x) => x.id !== c.id));
                      })
                    }
                    className="icon-btn hover:text-danger"
                    aria-label={`Remove ${c.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run('Saving…', async () => added(await api.addCertificate(hackathonId, { name: title, onProfile, link: link.trim() })));
          }}
          className="mt-3 space-y-3"
        >
          <div>
            <label htmlFor="certificate-name" className="field-label">
              Name
            </label>
            <input id="certificate-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Certificate" className="field" />
          </div>
          <div>
            <label htmlFor="certificate-link" className="field-label">
              Link to the certificate
            </label>
            <input
              id="certificate-link"
              type="url"
              pattern="https?://.+"
              title="A web address starting with https://"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://…"
              className="field"
            />
          </div>
          <label className="tap flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={onProfile} onChange={(e) => setOnProfile(e.target.checked)} className="w-4 h-4 accent-[var(--accent)]" />
            Show it on my public profile
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy !== null || !link.trim()} className="btn btn-primary">
              <Link2 className="w-4 h-4" />
              Add link
            </button>
            {uploads && (
              <>
                <input
                  ref={input}
                  type="file"
                  id="certificate-file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  disabled={busy !== null}
                  onChange={(e) => e.target.files?.[0] && void addFile(e.target.files[0])}
                  className="peer sr-only"
                />
                <label
                  htmlFor="certificate-file"
                  className={`btn btn-secondary cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-accent ${busy ? 'opacity-60 pointer-events-none' : ''}`}
                >
                  <Upload className="w-4 h-4" />
                  Upload a file instead
                </label>
              </>
            )}
            <button type="button" onClick={() => setAdding(false)} className="btn btn-ghost">
              Cancel
            </button>
          </div>
          {uploads && <p className="text-xs text-ink-3">A picture or PDF, up to 10 MB. Your team can open it too.</p>}
        </form>
      )}
      <p role="status" className="text-sm text-ink-3">
        {busy}
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
};
