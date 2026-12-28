import { HackathonOutcome, HackathonView, SubmissionLinks } from './types';

export const OUTCOME_LABEL: Record<HackathonOutcome, string> = {
  pending: 'Waiting for results',
  participated: 'Took part',
  shortlisted: 'Shortlisted',
  finalist: 'Finalist',
  winner: 'Won a prize',
};

export const SUBMISSION_FIELDS: { key: keyof SubmissionLinks; label: string; placeholder: string }[] = [
  { key: 'repoUrl', label: 'Code repository', placeholder: 'https://github.com/team/project' },
  { key: 'demoVideoUrl', label: 'Demo video', placeholder: 'https://youtu.be/…' },
  { key: 'deckUrl', label: 'Pitch deck', placeholder: 'https://docs.google.com/presentation/…' },
  { key: 'projectUrl', label: 'Project page', placeholder: 'https://devpost.com/software/…' },
];

export function submissionReadiness(links: SubmissionLinks) {
  const done = SUBMISSION_FIELDS.filter((f) => links[f.key]).length;
  return { done, total: SUBMISSION_FIELDS.length, ready: done === SUBMISSION_FIELDS.length };
}

/** What the countdown runs to: the submission deadline, then the final presentation; null once both have passed */
export function countdownTarget(h: HackathonView, now = new Date()) {
  const options = [
    { at: h.submissionDeadline, label: 'until submissions close' },
    { at: h.finalPresentationDate, label: 'until the final presentation' },
  ];
  const next = options.find((o) => o.at && new Date(o.at) > now);
  return next ? { at: new Date(next.at!), label: next.label } : null;
}

// What the form used to save when it was left empty; older hackathons still have it
const NO_STATEMENT = 'No problem statement provided.';

/** The problem statement, or empty when nobody has added one */
export const problemStatementOf = (h: Pick<HackathonView, 'problemStatement'>) =>
  h.problemStatement.trim() === NO_STATEMENT ? '' : h.problemStatement.trim();
