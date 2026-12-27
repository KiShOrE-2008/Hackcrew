import { useEffect, useState } from 'react';
import { api } from './api';

/*
 * Unread chat messages per hackathon and project, shared by the header and the lists. One request a minute while
 * the app is in view, however many parts of the page show a count.
 */
export type Unread = Map<string, { kind: 'hackathon' | 'project'; count: number }>;

const EVERY_MS = 60_000;
let rooms: Unread = new Map();
let loadedAt = 0;
let watchers = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const changed = () => window.dispatchEvent(new Event('chat-unread'));

function load() {
  if (document.visibilityState !== 'visible' || Date.now() - loadedAt < EVERY_MS / 2) return;
  loadedAt = Date.now();
  api
    .chatUnread()
    .then((list) => {
      rooms = new Map(list.map((r) => [r.id, { kind: r.kind, count: r.count }]));
      changed();
    })
    .catch(() => undefined);
}

/** The chat was opened, so nothing in it is unread */
export function markChatRead(id: string) {
  if (!rooms.has(id)) return;
  rooms = new Map([...rooms].filter(([key]) => key !== id));
  changed();
}

export function useUnread(): Unread {
  const [value, setValue] = useState(rooms);
  useEffect(() => {
    const update = () => setValue(rooms);
    window.addEventListener('chat-unread', update);
    if (watchers++ === 0) {
      timer = setInterval(load, EVERY_MS);
      document.addEventListener('visibilitychange', load);
    }
    load();
    return () => {
      window.removeEventListener('chat-unread', update);
      if (--watchers === 0) {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', load);
      }
    };
  }, []);
  return value;
}
