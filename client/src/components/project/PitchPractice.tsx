import React, { useCallback, useState } from 'react';
import { AiNote } from '@/components/AiNote';
import { useAi } from '@/lib/useAi';
import { api } from '@/lib/api';
import type { AiQuestion, ProjectView } from '@/lib/types';
import { Modal } from './Modal';

/** Questions judges are likely to ask about this project, to answer out loud before seeing the tip */
export const PitchPractice: React.FC<{ project: ProjectView; onClose: () => void }> = ({ project, onClose }) => {
  const { status, refresh } = useAi();
  const [questions, setQuestions] = useState<AiQuestion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => onClose(), [onClose]);

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      setQuestions(await api.aiQuestions(project.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
    }
    setBusy(false);
    refresh();
  };

  return (
    <Modal title="Pitch practice" onClose={close} size="lg">
      <div className="px-6 py-6 space-y-4">
        <p className="text-sm text-ink-2">
          Get the questions a judge would likely ask about {project.title}. Answer each one out loud, then open the tip.
        </p>
        <AiNote
          status={status}
          label={questions ? 'New questions' : 'Get questions'}
          sends="the project's name, pitch, description, tech stack, milestones and card titles"
          busy={busy}
          error={error}
          onAsk={ask}
        />
        {questions && (
          <ol className="space-y-3">
            {questions.map((q, i) => (
              <li key={q.question} className="rounded-xl border border-rule bg-surface px-4 py-3">
                <p className="text-sm font-medium">
                  {i + 1}. {q.question}
                </p>
                <details className="mt-2 text-sm text-ink-2">
                  <summary className="tap-area cursor-pointer text-accent">Show the tip</summary>
                  <p className="mt-2">{q.why}</p>
                  <p className="mt-1">{q.tip}</p>
                </details>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Modal>
  );
};
