import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, X } from 'lucide-react';
import { HackathonView, HackathonPriority, HackathonMode, HackathonStatus } from '@/lib/types';
import { problemStatementOf } from '@/lib/hackathon';
import { EventImport, type EventFill } from './EventImport';
import { generateCode, generateId, toDateTimeLocal } from '@/lib/utils';

export type HackathonFormTab = 'basics' | 'dates' | 'problem';

interface HackathonFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  // For a new hackathon: resolves to what went wrong, which is shown with everything typed still there
  onSubmit: (hackathon: HackathonView) => Promise<string | null> | void;
  // When provided, the modal edits this hackathon instead of creating a new one
  hackathon?: HackathonView | null;
  // Editing: the tab to open on
  tab?: HackathonFormTab;
  // Adding: the team name to start with, usually the one from last time
  teamName?: string;
}

const DOMAIN_OPTIONS = [
  'Artificial Intelligence',
  'Infrastructure',
  'Cybersecurity',
  'Web3 & Crypto',
  'ClimateTech',
  'FinTech',
];

const STATUS_OPTIONS: { value: HackathonStatus; label: string }[] = [
  { value: 'not_started', label: 'Not started' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'completed', label: 'Completed' },
];

const TABS: { id: HackathonFormTab; label: string }[] = [
  { id: 'basics', label: 'Basics' },
  { id: 'dates', label: 'Dates' },
  { id: 'problem', label: 'Problem statement' },
];

const inHours = (hours: number) => () => new Date(Date.now() + hours * 60 * 60 * 1000);
/** Shortcuts for the usual lengths; a week ends with that day */
const QUICK_DEADLINES = [
  { label: 'In 24 hours', at: inHours(24) },
  { label: 'In 48 hours', at: inHours(48) },
  {
    label: 'In a week',
    at: () => {
      const d = new Date();
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7, 23, 59);
    },
  },
];

const toIso = (value: string) => (value ? new Date(value).toISOString() : null);

export const HackathonFormModal: React.FC<HackathonFormModalProps> = ({ isOpen, hackathon, tab = 'basics', ...rest }) => {
  if (!isOpen) return null;

  // Keyed so the form state resets whenever a different hackathon is opened
  return <HackathonForm key={hackathon?.id ?? 'new'} hackathon={hackathon ?? null} startTab={tab} {...rest} />;
};

interface HackathonFormProps extends Omit<HackathonFormModalProps, 'isOpen' | 'tab'> {
  hackathon: HackathonView | null;
  startTab: HackathonFormTab;
}

/** Adding asks for the name, team and deadline, with a few optional details folded away; editing has everything, in tabs */
const HackathonForm: React.FC<HackathonFormProps> = ({ hackathon, startTab, teamName: usualTeam = '', onClose, onSubmit }) => {
  const isEdit = hackathon !== null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [tab, setTab] = useState(startTab);
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tabButtons = useRef<Partial<Record<HackathonFormTab, HTMLButtonElement | null>>>({});

  const [title, setTitle] = useState(hackathon?.title ?? '');
  const [teamName, setTeamName] = useState(hackathon?.teamName ?? usualTeam);
  const [domain, setDomain] = useState(hackathon?.domain ?? '');
  const [psId, setPsId] = useState(hackathon?.psId ?? '');
  const [problemStatement, setProblemStatement] = useState(hackathon ? problemStatementOf(hackathon) : '');
  const [mode, setMode] = useState<HackathonMode | ''>(hackathon?.mode ?? '');
  const [priority, setPriority] = useState<HackathonPriority>(hackathon?.priority ?? 'medium');
  const [status, setStatus] = useState<HackathonStatus>(hackathon?.status ?? 'in_progress');
  const [kickoffDate, setKickoffDate] = useState(toDateTimeLocal(hackathon?.kickoffDate ?? null));
  const [submissionDeadline, setSubmissionDeadline] = useState(toDateTimeLocal(hackathon?.submissionDeadline ?? null));
  const [quickDeadline, setQuickDeadline] = useState<string | null>(null);
  const [registrationDeadline, setRegistrationDeadline] = useState(toDateTimeLocal(hackathon?.registrationDeadline ?? null));
  const [shortlistDate, setShortlistDate] = useState(toDateTimeLocal(hackathon?.shortlistDate ?? null));
  const [finalPresentationDate, setFinalPresentationDate] = useState(toDateTimeLocal(hackathon?.finalPresentationDate ?? null));
  const [websiteLink, setWebsiteLink] = useState(hackathon?.websiteLink ?? '');
  // What an event link filled in, so a second link does not leave the first one's dates behind
  const [imported, setImported] = useState({ mode: '', registration: '', deadline: '' });
  const [hasRegistration, setHasRegistration] = useState(false);

  // Keep a custom track selectable when editing a hackathon created with one
  const domainOptions = !domain || DOMAIN_OPTIONS.includes(domain) ? DOMAIN_OPTIONS : [domain, ...DOMAIN_OPTIONS];

  /** Puts in what an event link gave, keeping what it did not */
  const fillFrom = (found: EventFill) => {
    const next = found.websiteLink ? { mode: '', registration: '', deadline: '' } : { ...imported };
    if (found.websiteLink) {
      setWebsiteLink(found.websiteLink);
      if (imported.mode && mode === imported.mode) setMode('');
      if (imported.registration && registrationDeadline === imported.registration) setRegistrationDeadline('');
      if (imported.deadline && submissionDeadline === imported.deadline) setSubmissionDeadline('');
    }
    if (found.title) setTitle(found.title);
    if (found.mode) {
      setMode(found.mode);
      next.mode = found.mode;
    }
    if (found.registrationDeadline) {
      next.registration = toDateTimeLocal(found.registrationDeadline);
      setRegistrationDeadline(next.registration);
      setHasRegistration(true);
    }
    if (found.submissionDeadline) {
      next.deadline = toDateTimeLocal(found.submissionDeadline);
      setSubmissionDeadline(next.deadline);
      setQuickDeadline(null);
    }
    setImported(next);
    if (found.websiteLink || found.mode || found.registrationDeadline) setShowMore(true);
  };

  /** Brings the first field that needs attention into view, wherever it is folded away, and says what is wrong */
  const showProblem = (form: HTMLFormElement) => {
    const field = form.querySelector<HTMLInputElement>('input:invalid, textarea:invalid, select:invalid');
    const panel = field?.closest<HTMLElement>('[data-tab]')?.dataset.tab as HackathonFormTab | undefined;
    flushSync(() => {
      if (panel) setTab(panel);
      if (field?.closest('[data-more]')) setShowMore(true);
    });
    field?.reportValidity();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    if (!e.currentTarget.checkValidity()) {
      showProblem(e.currentTarget);
      return;
    }
    if (!title.trim() || !teamName.trim()) {
      setTab('basics');
      setError('Fill in the hackathon name and your team name.');
      return;
    }

    const details = {
      title: title.trim(),
      teamName: teamName.trim(),
      domain: domain.trim(),
      psId: psId.trim(),
      problemStatement: problemStatement.trim(),
      priority,
      mode: mode || null,
      submissionDeadline: toIso(submissionDeadline),
      registrationDeadline: toIso(registrationDeadline),
      shortlistDate: toIso(shortlistDate),
      finalPresentationDate: toIso(finalPresentationDate),
      websiteLink: websiteLink.trim() || null,
    };

    if (hackathon) {
      void onSubmit({ ...hackathon, ...details, status, kickoffDate: toIso(kickoffDate) ?? hackathon.kickoffDate });
      onClose();
      return;
    }

    const now = new Date();
    if (kickoffDate && submissionDeadline && new Date(submissionDeadline) <= new Date(kickoffDate)) {
      setShowMore(true);
      setError('The submission deadline must be after the kickoff.');
      return;
    }
    // Without a kickoff it starts now, or at its deadline for one that is already over
    const deadline = submissionDeadline ? new Date(submissionDeadline) : null;
    const kickoff = kickoffDate ? new Date(kickoffDate) : deadline && deadline < now ? deadline : now;

    const id = generateId();
    const starter = (taskId: string, taskTitle: string, weight: number) => ({
      id: taskId,
      title: taskTitle,
      completed: false,
      weight,
      assigneeId: null,
      assigneeName: 'Unassigned',
      assigneeAvatar: '',
      dueDate: null,
    });
    setSaving(true);
    const problem = await onSubmit({
      id,
      code: generateCode(id),
      ...details,
      status: kickoff > now ? 'not_started' : 'in_progress',
      kickoffDate: kickoff.toISOString(),
      completion: 0,
      timeRemaining: submissionDeadline ? 'Active' : 'No deadline',
      bannerImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=800&q=80',
      // The server adds the creator to the team as its lead
      operatives: [],
      tasks: [
        starter('t-init-1', 'Read the problem statement and judging criteria', 1),
        starter('t-init-2', 'Set up the repository and project structure', 2),
      ],
      submission: { repoUrl: '', demoVideoUrl: '', deckUrl: '', projectUrl: '' },
      result: { outcome: 'pending', placement: '', prize: '', notes: '' },
      reminders: { enabled: true, daysBefore: [7, 3, 1] },
    });
    setSaving(false);
    if (problem) setError(problem);
    else onClose();
  };

  const onTabKey = (e: React.KeyboardEvent) => {
    const at = TABS.findIndex((t) => t.id === tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length].id;
    setTab(next);
    tabButtons.current[next]?.focus();
  };

  // --- Fields, placed differently for adding and editing ---

  const nameField = (
    <div>
      <label htmlFor="hf-title" className="field-label">Hackathon name</label>
      <input
        id="hf-title"
        type="text"
        required
        autoFocus={!isEdit}
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Global AI Challenge 2026"
        className="field"
      />
    </div>
  );
  const teamField = (
    <div>
      <label htmlFor="hf-team" className="field-label">Your team name</label>
      <input
        id="hf-team"
        type="text"
        required
        maxLength={200}
        value={teamName}
        onChange={(e) => setTeamName(e.target.value)}
        placeholder="BlockMasters"
        className="field"
      />
    </div>
  );
  const websiteField = (
    <div className="sm:col-span-2">
      <label htmlFor="hf-link" className="field-label">Event website</label>
      <input
        id="hf-link"
        type="url"
        value={websiteLink}
        onChange={(e) => setWebsiteLink(e.target.value)}
        placeholder="https://…"
        className="field"
      />
    </div>
  );
  const trackField = (
    <div>
      <label htmlFor="hf-domain" className="field-label">Track</label>
      <select id="hf-domain" value={domain} onChange={(e) => setDomain(e.target.value)} className="field">
        <option value="">Not set</option>
        {domainOptions.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </select>
    </div>
  );
  const formatField = (
    <div>
      <label htmlFor="hf-mode" className="field-label">Format</label>
      <select id="hf-mode" value={mode} onChange={(e) => setMode(e.target.value as HackathonMode | '')} className="field">
        <option value="">Not set</option>
        <option value="online">Online</option>
        <option value="offline">In person</option>
        <option value="hybrid">Hybrid</option>
      </select>
    </div>
  );
  const dateField = (id: string, label: string, value: string, onChange: (value: string) => void) => (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <input id={id} type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} className="field tabular-nums" />
    </div>
  );

  const addBody = (
    <>
      <EventImport onFill={fillFrom} isDeadline={(iso) => submissionDeadline !== '' && submissionDeadline === toDateTimeLocal(iso)} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
        {nameField}
        {teamField}
      </div>
      <div>
        <label htmlFor="hf-deadline" className="field-label">Submission deadline</label>
        <input
          id="hf-deadline"
          type="datetime-local"
          value={submissionDeadline}
          onChange={(e) => {
            setSubmissionDeadline(e.target.value);
            setQuickDeadline(null);
          }}
          aria-describedby="hf-deadline-hint"
          className="field tabular-nums"
        />
        <div role="group" aria-label="Quick deadlines" className="mt-2 flex flex-wrap gap-2">
          {QUICK_DEADLINES.map((q) => (
            <button
              key={q.label}
              type="button"
              aria-pressed={quickDeadline === q.label}
              onClick={() => {
                setSubmissionDeadline(toDateTimeLocal(q.at().toISOString()));
                setQuickDeadline(q.label);
              }}
              className={`tap rounded-lg border px-3 h-8 text-sm cursor-pointer transition-colors ${
                quickDeadline === q.label ? 'border-accent bg-accent-soft text-accent font-medium' : 'border-rule text-ink-2 hover:bg-sunken'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
        <p id="hf-deadline-hint" className="mt-2 text-xs text-ink-3">
          Not sure yet? Leave it empty and add it later.
        </p>
      </div>
      <div className="border-t border-rule pt-3">
        <button
          type="button"
          aria-expanded={showMore}
          aria-controls="hf-more"
          onClick={() => setShowMore((s) => !s)}
          className="tap flex w-full items-center justify-between gap-2 rounded-lg py-1 text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
        >
          Add more details (optional)
          <ChevronDown className={`w-4 h-4 transition-transform ${showMore ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        <div id="hf-more" data-more hidden={!showMore}>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {websiteField}
            {trackField}
            {formatField}
            {dateField('hf-kickoff', 'Kickoff', kickoffDate, setKickoffDate)}
            {hasRegistration && dateField('hf-registration', 'Registration closes', registrationDeadline, setRegistrationDeadline)}
          </div>
        </div>
      </div>
    </>
  );

  const panel = (id: HackathonFormTab, children: React.ReactNode) => (
    <div role="tabpanel" id={`hf-panel-${id}`} aria-labelledby={`hf-tab-${id}`} data-tab={id} hidden={tab !== id}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>
    </div>
  );
  const editBody = (
    <>
      {panel(
        'basics',
        <>
          {nameField}
          {teamField}
          {websiteField}
          {trackField}
          {formatField}
          <div>
            <label htmlFor="hf-status" className="field-label">Status</label>
            <select id="hf-status" value={status} onChange={(e) => setStatus(e.target.value as HackathonStatus)} className="field">
              {STATUS_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="hf-priority" className="field-label">Priority</label>
            <select id="hf-priority" value={priority} onChange={(e) => setPriority(e.target.value as HackathonPriority)} className="field">
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </>
      )}
      {panel(
        'dates',
        <>
          {dateField('hf-kickoff', 'Kickoff', kickoffDate, setKickoffDate)}
          {dateField('hf-deadline', 'Submission deadline', submissionDeadline, setSubmissionDeadline)}
          {dateField('hf-registration', 'Registration closes', registrationDeadline, setRegistrationDeadline)}
          {dateField('hf-shortlist', 'Shortlist announced', shortlistDate, setShortlistDate)}
          {dateField('hf-final', 'Final presentation', finalPresentationDate, setFinalPresentationDate)}
          <p className="sm:col-span-2 text-xs text-ink-3">Leave any date empty if the event doesn't have it, or hasn't announced it yet.</p>
        </>
      )}
      {panel(
        'problem',
        <>
          <div className="sm:col-span-2">
            <label htmlFor="hf-ps" className="field-label">Description</label>
            <textarea
              id="hf-ps"
              rows={8}
              maxLength={10000}
              value={problemStatement}
              onChange={(e) => setProblemStatement(e.target.value)}
              placeholder="What the organisers are asking you to build, and how it will be judged"
              className="field resize-y"
            />
          </div>
          <div>
            <label htmlFor="hf-psid" className="field-label">ID, if it has one</label>
            <input id="hf-psid" type="text" maxLength={100} value={psId} onChange={(e) => setPsId(e.target.value)} placeholder="PS-AI-04" className="field" />
          </div>
        </>
      )}
    </>
  );

  return (
    <div className="fixed inset-0 z-50 flex sm:items-center justify-center sm:p-4">
      <button className="fixed inset-0 bg-scrim cursor-default" aria-label="Close" onClick={onClose} />
      {/* The whole screen on phones, and one height for every tab. The buttons at the bottom stay in view while the fields scroll */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="hackathon-form-heading"
        className={`relative flex flex-col bg-paper w-full h-dvh sm:max-h-full sm:border sm:border-rule sm:rounded-2xl animate-rise shadow-2xl shadow-ink/20 ${
          isEdit ? 'sm:h-[36rem] sm:max-w-2xl' : 'sm:h-auto sm:max-w-3xl'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between px-5 sm:px-6 h-16 border-b border-rule">
          <h2 id="hackathon-form-heading" className="font-display text-xl font-semibold">
            {isEdit ? 'Edit hackathon' : 'Add a hackathon'}
          </h2>
          <button onClick={onClose} className="icon-btn" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Checked in handleSubmit, which can open the tab or section a field is folded away in */}
        <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          {isEdit && (
            <div role="tablist" aria-label="Details" onKeyDown={onTabKey} className="flex shrink-0 gap-1 overflow-x-auto border-b border-rule px-3 sm:px-4 py-2">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabButtons.current[t.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`hf-tab-${t.id}`}
                  aria-controls={`hf-panel-${t.id}`}
                  aria-selected={tab === t.id}
                  tabIndex={tab === t.id ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  className={`tap shrink-0 rounded-lg px-3 h-9 text-sm cursor-pointer transition-colors ${
                    tab === t.id ? 'bg-sunken text-ink font-medium' : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">{isEdit ? editBody : addBody}</div>

          <div className="shrink-0 border-t border-rule px-5 sm:px-6 py-4">
            {error && (
              <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={onClose} className="btn btn-ghost">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn btn-primary">
                {isEdit ? 'Save changes' : saving ? 'Adding…' : 'Add hackathon'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
