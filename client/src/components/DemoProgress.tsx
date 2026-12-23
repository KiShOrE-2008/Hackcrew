import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check } from 'lucide-react';
import { api } from '@/lib/api';
import { LoadingMark, Spinner } from './Loading';

const STEPS = ['Creating a private demo account', 'Adding sample hackathons, tasks and a project', 'Opening your dashboard'];

/**
 * Starting the demo takes a second or two (the server creates an account and fills it with samples), so it gets
 * a screen of its own that shows what is happening instead of a button that just says "Starting…".
 * The first two steps are one request to the server; the second is shown once it has had a moment to start
 */
export function useStartDemo(to = '/dashboard') {
  const navigate = useNavigate();
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (step !== 0) return;
    const timer = setTimeout(() => setStep((s) => (s === 0 ? 1 : s)), 700);
    return () => clearTimeout(timer);
  }, [step]);

  const start = async () => {
    setError(null);
    setStep(0);
    try {
      await api.demo();
      setStep(2);
      // A moment on the last step, so it reads as finished rather than flashing past
      setTimeout(() => navigate(to, { replace: true }), 350);
    } catch (err) {
      setStep(null);
      setError(err instanceof Error ? err.message : 'Could not start the demo. Try again.');
    }
  };

  const overlay =
    step === null ? null : (
      <div className="fixed inset-0 z-[70] bg-paper/95 backdrop-blur-sm flex items-center justify-center px-6" role="status" aria-live="polite">
        <div className="animate-rise w-full max-w-sm text-center">
          <div className="flex justify-center">
            <LoadingMark size={52} />
          </div>
          <h2 className="mt-5 font-display text-2xl font-semibold tracking-tight">Setting up your demo</h2>
          <ol className="mt-6 space-y-3 text-left">
            {STEPS.map((label, i) => {
              const done = i < step;
              const active = i === step;
              return (
                <li key={label} className={`flex items-center gap-3 text-sm ${done || active ? 'text-ink' : 'text-ink-3'}`}>
                  <span
                    className={`grid place-items-center w-6 h-6 rounded-full shrink-0 ${
                      done ? 'bg-ok-soft text-ok' : active ? 'bg-accent-soft' : 'bg-sunken'
                    }`}
                  >
                    {done ? <Check className="w-3.5 h-3.5" /> : active ? <Spinner className="w-3.5 h-3.5" /> : null}
                  </span>
                  {label}
                  {done && <span className="sr-only">, done</span>}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    );

  return { start, starting: step !== null, error, overlay };
}
