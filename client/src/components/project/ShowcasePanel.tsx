import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Copy, ExternalLink, Globe } from 'lucide-react';
import { api } from '@/lib/api';
import { previewCard } from '@/lib/previewCard';
import { ShowcaseSettings } from '@/lib/types';

interface Props {
  projectId: string;
  isDemo: boolean;
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

/** The owner's switch for the project's public page, and which pictures it shows */
export const ShowcasePanel: React.FC<Props> = ({ projectId, isDemo, onToast }) => {
  const [settings, setSettings] = useState<ShowcaseSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${window.location.origin}/p/${projectId}`;

  useEffect(() => {
    if (isDemo) return;
    let live = true;
    api
      .showcase(projectId)
      .then((s) => live && setSettings(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId, isDemo]);

  // Keeps the picture in link previews up to date with the name, pitch, award and first screenshot. Best effort:
  // without it, shared links show the general Hackcrew picture. Each version is tried once
  const drawn = useRef('');
  const card = settings?.card;
  useEffect(() => {
    if (!card?.stale || drawn.current === card.signature) return;
    drawn.current = card.signature;
    void previewCard(card)
      .then((jpeg) => (jpeg ? api.savePreviewCard(projectId, card.signature, jpeg) : null))
      .then((saved) => saved && setSettings((s) => (s?.card.signature === saved.card.signature ? saved : s)))
      .catch(() => undefined);
  }, [card, projectId]);

  const save = async (on: boolean, screenshots: string[], done?: [string, string]) => {
    setBusy(true);
    try {
      setSettings(await api.saveShowcase(projectId, { on, screenshots }));
      if (done) onToast(...done);
    } catch (err) {
      onToast('Could not change the public page', err instanceof Error ? err.message : 'Please try again.', 'alert');
    } finally {
      setBusy(false);
    }
  };
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => onToast('Link copied', url),
      () => onToast('Copy this link', url, 'info')
    );

  const picked = (settings?.images ?? []).filter((i) => i.picked).map((i) => i.id);
  return (
    <section aria-labelledby="showcase-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
      <h2 id="showcase-heading" className="font-display text-lg font-semibold">
        Public page
      </h2>
      {isDemo ? (
        <p className="mt-2 text-sm text-ink-3">Demo accounts can't publish a project page.</p>
      ) : !settings ? (
        <p className="mt-2 text-sm text-ink-3">Loading…</p>
      ) : !settings.on ? (
        <>
          <p className="mt-2 text-sm text-ink-2">
            Share this project with anyone: its pitch, description, video, links, result and team. Cards, notes and
            other files stay private, and teammates are named only if their own profile is public.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => save(true, [], ['The page is public', 'Anyone with the link can open it.'])}
            className="btn btn-secondary mt-3"
          >
            <Globe className="w-4 h-4" />
            Publish page
          </button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-2">Anyone with the link can see it. Edits to the project show there too.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={`/p/${projectId}`} className="btn btn-secondary text-sm py-1.5">
              <ExternalLink className="w-4 h-4" />
              View
            </Link>
            <button type="button" onClick={copy} className="btn btn-secondary text-sm py-1.5">
              <Copy className="w-4 h-4" />
              Copy link
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => save(false, [], ['The page is private', 'The link no longer works.'])}
              className="btn btn-ghost text-sm py-1.5"
            >
              Unpublish
            </button>
          </div>
          {!settings.card.stale && (
            <figure className="mt-4">
              <img
                src={`${api.previewCardUrl(projectId)}?v=${settings.card.signature}`}
                alt={`Preview: ${[settings.card.title, settings.card.award].filter(Boolean).join(', ')}`}
                className="w-full aspect-[1200/630] rounded-lg border border-rule bg-sunken"
              />
              <figcaption className="mt-1 text-xs text-ink-3">How the link looks in WhatsApp, LinkedIn and other apps.</figcaption>
            </figure>
          )}
          <fieldset className="mt-4">
            <legend className="field-label">Screenshots on the page</legend>
            {settings.images.length === 0 ? (
              <p className="text-sm text-ink-3">Attach pictures to this project's cards to pick them here.</p>
            ) : (
              <ul className="grid grid-cols-3 gap-2">
                {settings.images.map((i) => (
                  <li key={i.id}>
                    <label className={`relative block cursor-pointer overflow-hidden rounded-lg border-2 ${i.picked ? 'border-accent' : 'border-rule'}`}>
                      <img src={api.fileUrl(i.id)} alt={i.name} loading="lazy" className="h-16 w-full object-cover bg-sunken" />
                      <input
                        type="checkbox"
                        checked={i.picked}
                        disabled={busy}
                        onChange={(e) => save(true, e.target.checked ? [...picked, i.id] : picked.filter((x) => x !== i.id))}
                        className="absolute left-1 top-1 w-4 h-4"
                        aria-label={`Show ${i.name} on the page`}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        </>
      )}
    </section>
  );
};
