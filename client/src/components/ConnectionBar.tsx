import React, { useEffect, useState } from 'react';
import { countQueued } from '@/lib/offline';
import { Wifi, WifiOff } from 'lucide-react';

/**
 * A note at the bottom of every page while the device is offline, saying what still works and how many changes
 * are waiting, and a short "Back online" when the connection returns
 */
export const ConnectionBar: React.FC = () => {
  const [state, setState] = useState<'online' | 'offline' | 'back'>(() => (navigator.onLine === false ? 'offline' : 'online'));

  const [waiting, setWaiting] = useState(0);
  // What the queue did when it was last sent
  const [synced, setSynced] = useState<{ sent: number; refused: number } | null>(null);

  useEffect(() => {
    let live = true;
    const count = () => void countQueued().then((n) => live && setWaiting(n));
    count();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (e: Event) => {
      setSynced((e as CustomEvent<{ sent: number; refused: number }>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setSynced(null), 5000);
    };
    window.addEventListener('offline-queue-changed', count);
    window.addEventListener('offline-synced', done);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener('offline-queue-changed', count);
      window.removeEventListener('offline-synced', done);
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offline = () => {
      clearTimeout(timer);
      setState('offline');
    };
    const online = () => {
      setState((s) => (s === 'offline' ? 'back' : s));
      timer = setTimeout(() => setState('online'), 3000);
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);

  if (state === 'online' && !synced) return null;
  const back = state !== 'offline';
  const changes = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`;
  const text = !back
    ? `You're offline, seeing your last saved copy. You can still tick tasks and move cards.${waiting ? ` ${changes(waiting)} waiting to send.` : ''}`
    : synced
      ? [synced.sent && `${changes(synced.sent)} made offline sent.`, synced.refused && `${changes(synced.refused)} could not be made: the task is gone or you left the team.`]
          .filter(Boolean)
          .join(' ')
      : 'Back online';
  return (
    <div
      role="status"
      aria-live="polite"
      // Clicks pass through it, so it never blocks what is underneath
      className={`animate-rise pointer-events-none fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-[65] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium shadow-lg ${
        back ? 'bg-ok text-paper' : 'bg-ink text-paper'
      }`}
    >
      {back ? <Wifi className="w-4 h-4" aria-hidden="true" /> : <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />}
      {text}
    </div>
  );
};
