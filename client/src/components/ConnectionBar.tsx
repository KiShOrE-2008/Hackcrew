import React, { useEffect, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

/**
 * A bar across the top of every page while the device is offline, so a failed save is not a mystery, and a
 * short "Back online" when the connection returns
 */
export const ConnectionBar: React.FC = () => {
  const [state, setState] = useState<'online' | 'offline' | 'back'>(() => (navigator.onLine === false ? 'offline' : 'online'));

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

  if (state === 'online') return null;
  const back = state === 'back';
  return (
    <div
      role="status"
      aria-live="polite"
      className={`animate-rise fixed top-0 inset-x-0 z-[65] flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium shadow-md ${
        back ? 'bg-ok text-paper' : 'bg-ink text-paper'
      }`}
    >
      {back ? <Wifi className="w-4 h-4" aria-hidden="true" /> : <WifiOff className="w-4 h-4" aria-hidden="true" />}
      {back ? 'Back online' : "You're offline. Changes won't save until you reconnect."}
    </div>
  );
};
