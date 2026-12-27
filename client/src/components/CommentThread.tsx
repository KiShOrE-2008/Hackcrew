import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { CommentView } from '@/lib/types';
import { getInitials } from '@/lib/utils';
import { timeAgo } from '@/lib/project';

interface Props {
  kind: 'hackathon' | 'project';
  parentId: string;
  itemId: string;
  // Teammates who can be mentioned, by username
  people: { name: string; username: string | null | undefined }[];
  // Called with the new count after a comment is added or deleted
  onCount?: (count: number) => void;
}

const LINK = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

/** Comment text with links and @mentions picked out; never as HTML */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(LINK).map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline break-all">
            {part}
          </a>
        ) : (
          part.split(/(@[a-z0-9_-]{3,30})/gi).map((bit, j) =>
            j % 2 === 1 ? (
              <span key={`${i}-${j}`} className="font-medium text-accent">
                {bit}
              </span>
            ) : (
              <React.Fragment key={`${i}-${j}`}>{bit}</React.Fragment>
            )
          )
        )
      )}
    </>
  );
}

/** The comments on one task or card, with a box to add one */
export const CommentThread: React.FC<Props> = ({ kind, parentId, itemId, people, onCount }) => {
  const [comments, setComments] = useState<CommentView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const box = useRef<HTMLTextAreaElement>(null);
  const handles = people.filter((p) => p.username).map((p) => p.username!);

  useEffect(() => {
    let live = true;
    api
      .comments(kind, parentId, itemId)
      .then((list) => live && setComments(list))
      .catch((err) => live && setError(err instanceof Error ? err.message : 'Could not load the comments.'));
    return () => {
      live = false;
    };
  }, [kind, parentId, itemId]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const added = await api.addComment(kind, parentId, itemId, text.trim());
      const next = [...(comments ?? []), added];
      setComments(next);
      onCount?.(next.length);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the comment.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: CommentView) => {
    if (!confirm('Delete your comment?')) return;
    try {
      await api.deleteComment(c.id);
      const next = (comments ?? []).filter((x) => x.id !== c.id);
      setComments(next);
      onCount?.(next.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the comment.');
    }
  };

  return (
    <div className="space-y-3">
      {comments === null && !error && <p className="text-sm text-ink-3">Loading comments…</p>}
      {comments && comments.length === 0 && <p className="text-sm text-ink-3">No comments yet.</p>}
      {comments && comments.length > 0 && (
        <ul className="space-y-3" aria-label="Comments">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-2.5">
              <span
                className="w-7 h-7 rounded-full bg-accent-soft text-accent text-[0.625rem] font-semibold flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                {getInitials(c.authorName)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-ink-3">
                  <span className="font-medium text-ink">{c.authorName}</span> · {timeAgo(c.createdAt, now)}
                </p>
                <p className="text-sm text-ink-2 whitespace-pre-line break-words">
                  <Rich text={c.text} />
                </p>
              </div>
              {c.mine && (
                <button
                  type="button"
                  onClick={() => remove(c)}
                  className="icon-btn w-7 h-7 shrink-0 hover:text-danger"
                  aria-label="Delete your comment"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <form onSubmit={send} className="space-y-2">
        <label htmlFor={`comment-${itemId}`} className="sr-only">
          Add a comment
        </label>
        <textarea
          ref={box}
          id={`comment-${itemId}`}
          rows={2}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(e);
          }}
          placeholder={handles.length ? `Add a comment. Mention someone with @${handles[0]}` : 'Add a comment'}
          className="field resize-y"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {handles.length > 0 ? (
            <p className="text-xs text-ink-3">
              Mention:{' '}
              {handles.slice(0, 6).map((h) => (
                <button
                  key={h}
                  type="button"
                  className="tap-area mr-2 text-accent hover:underline"
                  onClick={() => {
                    setText((t) => `${t}${t && !t.endsWith(' ') ? ' ' : ''}@${h} `);
                    box.current?.focus();
                  }}
                >
                  @{h}
                </button>
              ))}
            </p>
          ) : (
            <span />
          )}
          <button type="submit" className="btn btn-secondary text-sm py-1.5" disabled={busy || !text.trim()}>
            {busy ? 'Sending…' : 'Comment'}
          </button>
        </div>
      </form>
    </div>
  );
};
