import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ListPlus, MessagesSquare, Pencil, SendHorizontal, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { ChatMessage } from '@/lib/types';
import { generateId } from '@/lib/utils';
import { markChatRead, useUnread } from '@/lib/unread';
import { Rich } from './CommentThread';
import { UnreadBadge } from './UnreadBadge';

interface Props {
  kind: 'hackathon' | 'project';
  id: string;
  title: string;
  people: { name: string; username: string | null | undefined }[];
  // The team lead can delete anyone's message
  canModerate: boolean;
}

const OPEN_POLL_MS = 3000;
const HIDDEN_POLL_MS = 30_000;
const EDIT_MS = 15 * 60 * 1000;

/** A message still on its way, or one that could not be sent */
interface Outgoing {
  key: string;
  text: string;
  failed: string | null;
}

/** The Chat button for a page's header, with its unread count, and the chat itself once opened */
export const TeamChat: React.FC<Props> = (props) => {
  // A tapped notification opens the chat with the page
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get('chat') === '1');
  const unread = useUnread().get(props.id)?.count;
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-secondary">
        <MessagesSquare className="w-4 h-4" />
        Chat
        <UnreadBadge count={open ? 0 : unread} />
      </button>
      {open && <ChatPanel {...props} onClose={close} />}
    </>
  );
};

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

const ChatPanel: React.FC<Props & { onClose: () => void }> = ({ kind, id, title, people, canModerate, onClose }) => {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [more, setMore] = useState(false);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const atEnd = useRef(true);

  /** Adds new messages and replaces changed ones, kept in the order they were sent */
  const merge = useCallback((news: ChatMessage[]) => {
    if (!news.length) return;
    setMessages((prev) => {
      const byId = new Map((prev ?? []).map((m) => [m.id, m]));
      for (const m of news) byId.set(m.id, m);
      return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
    });
  }, []);

  // The latest messages, then whatever changed since, for as long as the chat is open
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let since: string | undefined;
    const poll = async () => {
      clearTimeout(timer);
      const visible = document.visibilityState === 'visible';
      try {
        const answer = await api.chat(kind, id, { since, here: visible });
        if (!live) return;
        if (!since) {
          setMessages((prev) => prev ?? []);
          setMore(answer.more);
        }
        since = answer.next;
        merge(answer.messages);
        setError(null);
        setNow(Date.now());
        if (visible) markChatRead(id);
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : 'The chat could not be loaded.');
      }
      if (live) timer = setTimeout(poll, document.visibilityState === 'visible' ? OPEN_POLL_MS : HIDDEN_POLL_MS);
    };
    void poll();
    const onVisible = () => document.visibilityState === 'visible' && void poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [kind, id, merge]);

  // Follow new messages, unless the person scrolled up to read
  useLayoutEffect(() => {
    if (list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, outgoing]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    // On window, where Android's back button sends its Escape (lib/native.ts)
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus();
    };
  }, [onClose]);

  const deliver = async (item: Outgoing) => {
    setOutgoing((prev) => [...prev.filter((o) => o.key !== item.key), { ...item, failed: null }]);
    try {
      merge([await api.sendChat(kind, id, item.text)]);
      setOutgoing((prev) => prev.filter((o) => o.key !== item.key));
    } catch (err) {
      const failed = err instanceof Error ? err.message : 'Not sent.';
      setOutgoing((prev) => prev.map((o) => (o.key === item.key ? { ...o, failed } : o)));
    }
  };

  const submit = async () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    if (editing) {
      const target = editing;
      setEditing(null);
      try {
        merge([await api.editChat(kind, id, target.id, value)]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not edit the message.');
      }
      return;
    }
    atEnd.current = true;
    void deliver({ key: generateId(), text: value, failed: null });
  };

  const [added, setAdded] = useState<string | null>(null);
  const makeTask = async (m: ChatMessage) => {
    try {
      const { title } = await api.chatToTask(kind, id, m.id);
      setAdded(title);
      // The page behind the chat loads the new task
      window.dispatchEvent(new Event('offline-synced'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the task.');
    }
  };

  const remove = async (m: ChatMessage) => {
    if (!confirm('Delete this message for everyone?')) return;
    try {
      merge([await api.deleteChat(kind, id, m.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the message.');
    }
  };

  const older = async () => {
    const first = messages?.[0];
    const el = list.current;
    if (!first || !el) return;
    const fromBottom = el.scrollHeight - el.scrollTop;
    try {
      const answer = await api.chat(kind, id, { before: first.id });
      merge(answer.messages);
      setMore(answer.more);
      // Stay on the message being read while older ones appear above it
      requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight - fromBottom;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load older messages.');
    }
  };

  const handles = people.flatMap((p) => (p.username ? [p.username] : []));
  return (
    <div
      role="dialog"
      aria-labelledby="chat-title"
      className="fixed inset-0 z-50 flex flex-col bg-surface shadow-xl sm:left-auto sm:w-[26rem] sm:border-l sm:border-rule"
    >
      <header className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="min-w-0">
          <h2 id="chat-title" className="font-display text-lg font-semibold">
            Team chat
          </h2>
          <p className="truncate text-xs text-ink-3">{title}</p>
        </div>
        <button type="button" onClick={onClose} className="icon-btn" aria-label="Close the chat">
          <X className="w-5 h-5" />
        </button>
      </header>

      <div
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        className="flex-1 overflow-y-auto overscroll-contain px-4 py-3"
      >
        {messages === null && !error && <p className="text-sm text-ink-3">Loading messages…</p>}
        {more && (
          <button type="button" onClick={older} className="btn btn-ghost mx-auto mb-3 flex text-sm">
            Load older messages
          </button>
        )}
        {messages?.length === 0 && outgoing.length === 0 && (
          <p className="py-10 text-center text-sm text-ink-3">No messages yet. Everyone on the team can read and write here.</p>
        )}
        <ol role="log" aria-label="Messages" className="space-y-2">
          {(messages ?? []).map((m, i, all) => {
            const prev = all[i - 1];
            const newDay = !prev || day(prev.createdAt) !== day(m.createdAt);
            // A run of messages from one person within a few minutes shows the name once
            const newRun = newDay || prev.authorId !== m.authorId || Date.parse(m.createdAt) - Date.parse(prev.createdAt) > 5 * 60_000;
            return (
              <li key={m.id}>
                {newDay && <p className="py-2 text-center text-xs text-ink-3">{day(m.createdAt)}</p>}
                {newRun && (
                  <p className={`mt-2 text-xs text-ink-3 ${m.mine ? 'text-right' : ''}`}>
                    <span className="font-medium text-ink-2">{m.mine ? 'You' : m.authorName}</span> {time(m.createdAt)}
                  </p>
                )}
                <div className={`group flex items-center gap-1 ${m.mine ? 'flex-row-reverse' : ''}`}>
                  {m.deleted ? (
                    <p className="text-sm italic text-ink-3">Message deleted</p>
                  ) : (
                    <>
                      <p
                        className={`max-w-[85%] whitespace-pre-line break-words rounded-2xl px-3 py-2 text-sm ${
                          m.mine ? 'bg-accent-soft text-ink' : 'bg-sunken text-ink'
                        }`}
                      >
                        <Rich text={m.text} />
                        {m.edited && <span className="text-xs text-ink-3"> (edited)</span>}
                      </p>
                      <button
                        type="button"
                        onClick={() => makeTask(m)}
                        className="icon-btn opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                        aria-label={`Make a task from: ${m.text.slice(0, 40)}`}
                        title="Make a task"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                      {m.mine && now - Date.parse(m.createdAt) < EDIT_MS && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(m);
                            setText(m.text);
                            box.current?.focus();
                          }}
                          className="icon-btn opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                          aria-label={`Edit your message: ${m.text.slice(0, 40)}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(m.mine || canModerate) && (
                        <button
                          type="button"
                          onClick={() => remove(m)}
                          className="icon-btn opacity-60 hover:text-danger sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                          aria-label={`Delete the message: ${m.text.slice(0, 40)}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
          {outgoing.map((o) => (
            <li key={o.key} className="flex flex-col items-end">
              <p className="max-w-[85%] whitespace-pre-line break-words rounded-2xl bg-accent-soft px-3 py-2 text-sm opacity-60">{o.text}</p>
              {o.failed ? (
                <p role="alert" className="mt-1 text-xs text-danger">
                  {o.failed}{' '}
                  <button type="button" onClick={() => deliver(o)} className="tap-area font-medium underline">
                    Try again
                  </button>
                </p>
              ) : (
                <p className="mt-1 text-xs text-ink-3">Sending…</p>
              )}
            </li>
          ))}
        </ol>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="border-t border-rule px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {error && (
          <p role="alert" className="mb-2 text-xs text-danger">
            {error}
          </p>
        )}
        {added && (
          <p role="status" className="mb-2 text-xs text-ok break-words">
            Added to tasks: {added.slice(0, 80)}
          </p>
        )}
        {editing && (
          <p className="mb-2 flex items-center justify-between text-xs text-ink-3">
            Editing your message
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setText('');
              }}
              className="tap-area text-accent hover:underline"
            >
              Cancel
            </button>
          </p>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="chat-text" className="sr-only">
            Message
          </label>
          <textarea
            ref={box}
            id="chat-text"
            rows={Math.min(5, text.split('\n').length)}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, Shift+Enter starts a new line; not while an input method is composing a word
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={handles.length > 1 ? 'Message, or @username' : 'Message'}
            className="field min-w-0 flex-1 resize-none"
          />
          <button type="submit" disabled={!text.trim()} className="btn btn-primary" aria-label={editing ? 'Save the edit' : 'Send'}>
            <SendHorizontal className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
