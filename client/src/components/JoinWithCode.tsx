import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { Ticket } from 'lucide-react';
import { Modal } from '@/components/project/Modal';

/** "ABCD-EFGH" as it is typed, whatever the person types between the letters */
const tidy = (typed: string) => {
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
};

/** A pasted invite link's code, or what was typed */
const read = (value: string) => tidy(value.match(/\/invite\/([\w-]+)/)?.[1] ?? value);

/** Joining a team with the code its lead shows, for people who cannot scan the QR code */
export const JoinWithCode: React.FC<{ className?: string }> = ({ className = 'btn btn-secondary' }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        <Ticket className="w-4 h-4" />
        Join with a code
      </button>
      {open && (
        <Modal title="Join a team" onClose={() => setOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 9) navigate(`/invite/${code}`);
            }}
            className="px-6 py-6 text-left"
          >
            <label htmlFor="join-code" className="field-label">
              Team code
            </label>
            <input
              id="join-code"
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(read(e.target.value))}
              placeholder="ABCD-EFGH"
              aria-describedby="join-code-hint"
              className="field text-center text-xl tracking-widest"
            />
            <p id="join-code-hint" className="mt-2 text-sm text-ink-3">
              Your team lead finds it on the hackathon's page, under Team. Or scan their QR code with your phone's camera.
            </p>
            <button type="submit" disabled={code.length !== 9} className="btn btn-primary w-full mt-5">
              Find the team
            </button>
          </form>
        </Modal>
      )}
    </>
  );
};
