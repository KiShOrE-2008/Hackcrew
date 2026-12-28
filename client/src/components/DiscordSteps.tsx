import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { DiscordCode } from '@/lib/types';

interface Props {
  code: DiscordCode;
  command: '/connect' | '/link';
  // Where to send the command
  where: string;
  // Looks whether the bot got the code: every few seconds, and when the person comes back to this page
  onLook: () => void;
  onExpire: () => void;
}

/** What to do in Discord with a one-time code */
export const DiscordSteps: React.FC<Props> = ({ code, command, where, onLook, onExpire }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') onLook();
    };
    const timer = setInterval(look, 4000);
    document.addEventListener('visibilitychange', look);
    const expire = setTimeout(onExpire, code.minutes * 60 * 1000);
    return () => {
      clearInterval(timer);
      clearTimeout(expire);
      document.removeEventListener('visibilitychange', look);
    };
  }, [code, onLook, onExpire]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.code);
      setCopied(true);
    } catch {
      // The code is selected with one click, to copy by hand
    }
  };

  return (
    <ol className="mt-3 space-y-3 text-sm text-ink-2 list-decimal pl-5">
      <li>
        <a href={code.inviteUrl} target="_blank" rel="noopener noreferrer" className="tap-area font-medium text-accent hover:underline">
          Add the bot to your server <ExternalLink className="inline w-3.5 h-3.5 -mt-0.5" aria-hidden="true" />
        </a>{' '}
        if it isn't there yet.
      </li>
      <li>
        {where}, type <code className="font-mono text-ink">{command}</code> and choose the Hackcrew command.
      </li>
      <li>
        Paste this code and send it:
        <span className="mt-1.5 flex items-center gap-2">
          <code className="min-w-0 flex-1 select-all break-all rounded-lg bg-sunken px-3 py-2 font-mono text-xs text-ink">{code.code}</code>
          <button type="button" onClick={copy} className="icon-btn shrink-0" aria-label="Copy the code" title="Copy the code">
            {copied ? <Check className="w-4 h-4 text-ok" /> : <Copy className="w-4 h-4" />}
          </button>
        </span>
      </li>
      <li className="list-none -ml-5 text-xs text-ink-3">It works once, for {code.minutes} minutes. This page updates by itself.</li>
    </ol>
  );
};
