import React, { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { readDates, readEventLink, readEventText, type FoundDate } from '@/lib/eventText';
import type { EventImport as UnstopEvent, HackathonMode } from '@/lib/types';
import { useAi } from '@/lib/useAi';
import { AiNote } from './AiNote';
import { Spinner } from './Loading';

export interface EventFill {
  title?: string;
  websiteLink?: string;
  mode?: HackathonMode | null;
  registrationDeadline?: string | null;
  submissionDeadline?: string;
}

interface Props {
  // Puts what was found in the form; anything left out or empty stays as it is
  onFill: (found: EventFill) => void;
  // To mark the round whose end is the deadline now
  isDeadline: (iso: string) => boolean;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Starts a new hackathon from its Unstop or Devpost link. It only fills in the form; nothing is saved */
export const EventImport: React.FC<Props> = ({ onFill, isDeadline }) => {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [event, setEvent] = useState<UnstopEvent | null>(null);
  const [askText, setAskText] = useState(false);
  const [text, setText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const { status, refresh } = useAi(askText);
  // An answer for a link that has been changed since is dropped
  const asked = useRef(0);

  const changeLink = (value: string) => {
    asked.current++;
    setLink(value);
    setBusy(false);
    setAiBusy(false);
    setAskText(false);
    setText('');
    for (const reset of [setError, setNote, setEvent, setAiError]) reset(null);
  };

  const fillIn = async () => {
    if (busy) return;
    setError(null);
    setNote(null);
    const found = readEventLink(link);
    if (!found) {
      setError('Paste the whole link, starting with https://');
      return;
    }
    if (found.site === 'devpost') {
      onFill({ title: found.title, websiteLink: found.url });
      setAskText(true);
      return;
    }
    if (found.site === 'other') {
      setError('Only links to an Unstop or Devpost event can be read. Type the details in below.');
      return;
    }
    const mine = ++asked.current;
    setBusy(true);
    try {
      const got = await api.importEvent(found.url);
      if (mine !== asked.current) return;
      setEvent(got);
      onFill({ title: got.title, websiteLink: got.url, mode: got.mode, registrationDeadline: got.registrationDeadline });
    } catch (err) {
      if (mine === asked.current) setError(err instanceof Error ? err.message : 'The link could not be read. Type the details in below.');
    } finally {
      if (mine === asked.current) setBusy(false);
    }
  };

  const applyDeadline = (deadline: FoundDate | null) => {
    if (deadline?.at) {
      onFill({ submissionDeadline: deadline.at });
      setNote(`Deadline filled in from “${deadline.text}”. It is shown in your time zone; check it against the page.`);
    } else if (deadline) {
      setNote(`The page says “${deadline.text}”, without the full date, time and time zone. Set the deadline yourself below.`);
    } else {
      setNote('No submission deadline found in this text. Set it yourself below.');
    }
  };

  const readText = (value: string) => {
    // An AI answer still on its way is for the older text
    asked.current++;
    setAiBusy(false);
    setText(value);
    setAiError(null);
    if (value.trim().length < 40) {
      setNote(null);
      return;
    }
    const found = readEventText(value);
    onFill({ mode: found.mode });
    applyDeadline(found.deadline);
  };

  const readWithAi = async () => {
    if (text.trim().length < 40) {
      setAiError("Paste the page's text first.");
      return;
    }
    const mine = ++asked.current;
    setAiBusy(true);
    setAiError(null);
    try {
      const got = await api.aiEvent(text);
      if (mine !== asked.current) return;
      onFill({ title: got.title, mode: got.mode });
      applyDeadline(got.deadline ? (readDates(got.deadline).at(-1) ?? { text: got.deadline, at: null }) : null);
    } catch (err) {
      if (mine === asked.current) setAiError(err instanceof Error ? err.message : 'The AI could not read it. Try again.');
    } finally {
      if (mine === asked.current) setAiBusy(false);
      refresh();
    }
  };

  const rounds = event?.rounds ?? [];
  const team = event?.teamSize;

  return (
    <div className="rounded-xl border border-rule bg-surface px-4 py-4">
      <label htmlFor="hf-import" className="field-label">Unstop or Devpost link (optional)</label>
      <div className="flex gap-2">
        <input
          id="hf-import"
          type="text"
          inputMode="url"
          autoComplete="off"
          maxLength={2000}
          value={link}
          onChange={(e) => changeLink(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            // Enter reads the link instead of adding the hackathon
            e.preventDefault();
            if (link.trim()) void fillIn();
          }}
          placeholder="https://unstop.com/…"
          className="field min-w-0 flex-1"
        />
        <button type="button" onClick={() => void fillIn()} disabled={busy || !link.trim()} className="btn btn-secondary shrink-0">
          {busy && <Spinner className="w-4 h-4" />}
          {busy ? 'Reading…' : 'Fill in'}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}

      {event && (
        <div role="status" className="mt-3 text-sm text-ink-2">
          <p>
            Filled in from Unstop. Check it before you add it.
            {event.registrationDeadline && ` Registration closes ${when(event.registrationDeadline)}.`}
            {team && ` Teams of ${team.min === team.max ? team.max : `${team.min} to ${team.max}`}.`}
          </p>
          {!rounds.length && <p className="mt-1">Unstop lists no rounds with dates, so set the submission deadline yourself.</p>}
        </div>
      )}
      {rounds.length > 0 && (
        <div role="group" aria-labelledby="hf-rounds-label" className="mt-3">
          <p id="hf-rounds-label" className="text-sm font-medium">Which round's end is your submission deadline?</p>
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {rounds.map((r, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={isDeadline(r.ends)}
                onClick={() => onFill({ submissionDeadline: r.ends })}
                className={`tap block w-full rounded-lg border px-3 py-2 text-left text-sm cursor-pointer transition-colors ${
                  isDeadline(r.ends) ? 'border-accent bg-accent-soft text-accent' : 'border-rule text-ink-2 hover:bg-sunken'
                }`}
              >
                <span className="block font-medium break-words">{r.title}</span>
                <span className="block text-xs tabular-nums">Ends {when(r.ends)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {askText && (
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="hf-import-text" className="field-label">Text from the Devpost page</label>
            <textarea
              id="hf-import-text"
              rows={3}
              maxLength={200_000}
              value={text}
              onChange={(e) => readText(e.target.value)}
              aria-describedby="hf-import-text-hint"
              className="field resize-y"
            />
            <p id="hf-import-text-hint" className="mt-2 text-xs text-ink-3">
              Devpost does not let other sites read its pages. Open the event there, select everything, copy it and paste it here to find the
              deadline. The name below came from the link, so check it.
            </p>
          </div>
          <AiNote status={status} label="Read it with AI" sends="the text you pasted, without links and email addresses," busy={aiBusy} error={aiError} onAsk={() => void readWithAi()} />
        </div>
      )}
      <p role="status" className={note ? 'mt-3 text-sm text-ink-2' : 'sr-only'}>
        {note}
      </p>
    </div>
  );
};
