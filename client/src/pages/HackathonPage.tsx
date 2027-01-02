import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, LogOut, Pencil, Timer, Trash2, Users } from 'lucide-react';
import { HackathonView, PersonSummary, TaskView, ToastMessage, HackathonStatus } from '@/lib/types';
import { api, ApiError, conflictCopy, type CurrentUser } from '@/lib/api';
import { Navbar } from '@/components/Navbar';
import { TaskChecklist, type TaskDraft } from '@/components/TaskChecklist';
import { HackathonFormModal, type HackathonFormTab } from '@/components/HackathonFormModal';
import { ToastContainer } from '@/components/ToastContainer';
import { SubmissionChecklist } from '@/components/hackathon/SubmissionChecklist';
import { countdownTarget, problemStatementOf, submissionReadiness } from '@/lib/hackathon';
import { ResultPanel } from '@/components/hackathon/ResultPanel';
import { RetroPanel } from '@/components/hackathon/RetroPanel';
import { JudgingPanel } from '@/components/hackathon/JudgingPanel';
import { CopyTeam } from '@/components/hackathon/CopyTeam';
import { DeadlineAlert } from '@/components/DeadlineAlert';
import { PitchCountdown } from '@/components/hackathon/PitchCountdown';
import { DetailsPanel } from '@/components/hackathon/DetailsPanel';
import { TeamPanel } from '@/components/hackathon/TeamPanel';
import { RemindersPanel } from '@/components/hackathon/RemindersPanel';
import { ProjectPanel } from '@/components/hackathon/ProjectPanel';
import { TeamActivityPanel } from '@/components/hackathon/TeamActivityPanel';
import { DiscoverPanel } from '@/components/hackathon/DiscoverPanel';
import { StarterTasks } from '@/components/hackathon/StarterTasks';
import { TeamChat } from '@/components/TeamChat';
import { MoneyPanel } from '@/components/hackathon/MoneyPanel';
import { DiscordPanel } from '@/components/DiscordPanel';
import { SetupList } from '@/components/hackathon/SetupList';
import { FreeTimePanel } from '@/components/hackathon/FreeTimePanel';
import { IdeaBoard } from '@/components/hackathon/IdeaBoard';
import { STATUS_META, describeDeadline, formatDate, generateId, isOverdue } from '@/lib/utils';
import { ErrorScreen } from '@/components/ErrorScreen';
import { PageSkeleton } from '@/components/Loading';
import { Menu } from '@/components/ui/Menu';

const MODE_LABEL: Record<string, string> = { online: 'online', offline: 'in person', hybrid: 'hybrid' };

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Please try again.');

// The page's content, by where the team is in the event
const STAGES = [
  { id: 'plan', label: 'Plan' },
  { id: 'build', label: 'Build' },
  { id: 'submit', label: 'Submit' },
  { id: 'after', label: 'Afterwards' },
] as const;
type Stage = (typeof STAGES)[number]['id'];

// How long a deleted task can still be brought back
const UNDO_MS = 6000;

function stageNow(h: HackathonView): Stage {
  // A link to a task's comments
  if (new URLSearchParams(window.location.search).has('comments')) return 'build';
  if (h.status === 'submitted' || h.status === 'completed') return 'after';
  if (isOverdue(h)) return 'submit';
  const ideas = h.ideas ?? [];
  if (h.status === 'not_started' || (ideas.length > 0 && !ideas.some((i) => i.chosen))) return 'plan';
  const left = h.submissionDeadline ? new Date(h.submissionDeadline).getTime() - Date.now() : Infinity;
  return left < 24 * 60 * 60 * 1000 ? 'submit' : 'build';
}

// Lets the header refresh notifications after deadlines or tasks change
const announceChange = () => window.dispatchEvent(new Event('hackathons-changed'));

export default function HackathonDetailPage() {
  const params = useParams();
  const navigate = useNavigate();
  const hackathonId = params.id ?? '';

  // Shown at once when it was just loaded, here or in the dashboard list, then refreshed
  const [hackathon, setHackathon] = useState<HackathonView | null>(
    () => api.cached.hackathon(hackathonId) ?? api.cached.hackathons()?.find((h) => h.id === hackathonId) ?? null
  );
  const [me, setMe] = useState<CurrentUser | null>(() => api.cached.me() ?? null);
  const [loading, setLoading] = useState(() => hackathon === null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  // The edit form's open tab; null while it is closed
  const [editTab, setEditTab] = useState<HackathonFormTab | null>(null);
  const closeEdit = useCallback(() => setEditTab(null), []);
  const [countdownOpen, setCountdownOpen] = useState(false);
  const closeCountdown = useCallback(() => setCountdownOpen(false), []);
  // Picked once when the hackathon first shows, so a change on the page never moves the person elsewhere
  const [picked, setPicked] = useState<{ id: string; stage: Stage } | null>(null);
  if (hackathon && picked?.id !== hackathon.id) setPicked({ id: hackathon.id, stage: stageNow(hackathon) });
  const stage = picked?.stage ?? 'build';
  const showStage = (next: Stage) => setPicked({ id: hackathonId, stage: next });

  // Deleted tasks wait here, hidden, until the chance to undo has passed. Deleting on the server also removes
  // their comments and files, which could not be brought back
  const [removing, setRemoving] = useState<string[]>([]);
  const pending = useRef<{ ids: string[]; timer: number; commit: () => void }>({ ids: [], timer: 0, commit: () => {} });
  useEffect(() => {
    const waiting = pending.current;
    // Leaving the page finishes the deletion
    return () => {
      if (!waiting.ids.length) return;
      window.clearTimeout(waiting.timer);
      waiting.commit();
    };
  }, [hackathonId]);
  // Captured once per mount so renders stay pure
  const [now] = useState(() => Date.now());

  useEffect(() => {
    if (!hackathonId) return;
    let cancelled = false;
    api
      .getHackathon(hackathonId)
      .then((h) => !cancelled && setHackathon(h))
      .catch((err) => {
        // A 404 shows the "not found" screen; anything else is a load failure
        if (!cancelled && !(err instanceof ApiError && err.status === 404)) setLoadError(err);
      })
      .finally(() => !cancelled && setLoading(false));
    api
      .me()
      .then((u) => !cancelled && setMe(u))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hackathonId, reloadKey]);

  // Ticks made offline were just sent: carry on from the server's copy
  useEffect(() => {
    if (!hackathonId) return;
    const refresh = () => void api.getHackathon(hackathonId).then(setHackathon).catch(() => undefined);
    window.addEventListener('offline-synced', refresh);
    return () => window.removeEventListener('offline-synced', refresh);
  }, [hackathonId]);

  const addToast = (title: string, message: string, type: ToastMessage['type'] = 'success') => {
    const id = `toast-${generateId()}`;
    setToasts((prev) => [...prev, { id, title, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  };

  /**
   * Shows a change straight away and saves it. If a teammate saved first, their version is loaded instead
   * and the change is not applied, so nobody's work is overwritten.
   */
  const save = async (changes: Partial<HackathonView>, successToast?: [string, string]) => {
    if (!hackathon) return false;
    const previous = hackathon;
    setHackathon({ ...hackathon, ...changes });
    try {
      const saved = await api.updateHackathon({ ...hackathon, ...changes });
      setHackathon(saved);
      announceChange();
      if (successToast) addToast(...successToast);
      return true;
    } catch (err) {
      const latest = conflictCopy(err);
      setHackathon(latest ?? previous);
      addToast(latest ? 'Not saved: a teammate changed it' : 'Could not save', errorMessage(err), 'alert');
      return false;
    }
  };

  const handleToggleTask = async (taskId: string) => {
    if (!hackathon) return;
    const task = hackathon.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const previous = hackathon;
    setHackathon({
      ...hackathon,
      tasks: hackathon.tasks.map((t) => (t.id === taskId ? { ...t, completed: !t.completed } : t)),
    });
    try {
      const updated = await api.setTaskDone(hackathon.id, taskId, !task.completed);
      if (updated) setHackathon(updated);
      announceChange();
    } catch (err) {
      setHackathon(previous);
      addToast('Could not update the task', errorMessage(err), 'alert');
    }
  };

  const assigneeFields = (assigneeId: string | null) => {
    const op = hackathon?.operatives.find((o) => o.id === assigneeId);
    return { assigneeId: op ? op.id : null, assigneeName: op?.name ?? 'Unassigned', assigneeAvatar: op?.avatar ?? '' };
  };

  const handleAddTask = (draft: TaskDraft) => {
    if (!hackathon) return;
    const task: TaskView = {
      id: `t-${generateId()}`,
      title: draft.title,
      completed: false,
      weight: draft.weight,
      dueDate: draft.dueDate,
      ...assigneeFields(draft.assigneeId),
    };
    save({ tasks: [...hackathon.tasks, task] }, [
      'Task added',
      task.assigneeId ? `"${task.title}" is assigned to ${task.assigneeName}.` : `"${task.title}" was added.`,
    ]);
  };

  const handleUpdateTask = (taskId: string, changes: Pick<TaskDraft, 'assigneeId' | 'dueDate'>) => {
    if (!hackathon) return;
    save(
      {
        tasks: hackathon.tasks.map((t) =>
          t.id === taskId ? { ...t, dueDate: changes.dueDate, ...assigneeFields(changes.assigneeId) } : t
        ),
      },
      ['Task updated', 'The assignee and due date were saved.']
    );
  };

  // The newest save and hackathon, for the deletion that runs a few seconds later
  useEffect(() => {
    pending.current.commit = () => {
      const ids = pending.current.ids;
      pending.current.ids = [];
      if (!hackathon || !ids.length) return;
      void save({ tasks: hackathon.tasks.filter((t) => !ids.includes(t.id)) }).then(() => setRemoving((r) => r.filter((id) => !ids.includes(id))));
    };
  });

  const handleDeleteTask = (taskId: string) => {
    const waiting = pending.current;
    window.clearTimeout(waiting.timer);
    waiting.ids = [...waiting.ids, taskId];
    waiting.timer = window.setTimeout(() => waiting.commit(), UNDO_MS);
    setRemoving(waiting.ids);
    const count = waiting.ids.length;
    setToasts((prev) => [
      ...prev.filter((t) => t.id !== 'toast-removed'),
      {
        id: 'toast-removed',
        type: 'info',
        title: count === 1 ? 'Task deleted' : `${count} tasks deleted`,
        message: 'You have a few seconds to undo.',
        action: {
          label: 'Undo',
          run: () => {
            window.clearTimeout(waiting.timer);
            waiting.ids = [];
            setRemoving([]);
          },
        },
      },
    ]);
    const timer = waiting.timer;
    window.setTimeout(() => {
      // A later deletion has its own, newer message
      if (waiting.timer === timer) setToasts((prev) => prev.filter((t) => t.id !== 'toast-removed'));
    }, UNDO_MS);
  };

  const handleStatusChange = (status: HackathonStatus) => {
    if (!hackathon || hackathon.status === status) return;
    const missing = submissionReadiness(hackathon.submission);
    save({ status }, [
      'Status changed',
      status === 'submitted' && !missing.ready
        ? `Marked as submitted. ${missing.total - missing.done} submission links are still empty.`
        : `Marked as ${STATUS_META[status].label.toLowerCase()}.`,
    ]);
  };

  const handleInvite = async (email: string, role: string) => {
    if (!hackathon) return false;
    try {
      const { hackathon: updated, emailed } = await api.inviteTeammate(hackathon.id, email, role);
      setHackathon(updated);
      addToast(
        'Teammate added',
        emailed ? `An invite email was sent to ${email}.` : `${email} was added to the team list. No email was sent.`
      );
      return true;
    } catch (err) {
      addToast('Could not add teammate', errorMessage(err), 'alert');
      return false;
    }
  };

  const handleInviteFriend = async (friend: PersonSummary, role: string) => {
    if (!hackathon) return false;
    try {
      const { hackathon: updated } = await api.inviteFriend(hackathon.id, friend.userId, role);
      setHackathon(updated);
      addToast('Invite sent', `${friend.name} (@${friend.username}) was invited as ${role}. They can join from their Friends page.`);
      return true;
    } catch (err) {
      addToast('Could not invite', errorMessage(err), 'alert');
      return false;
    }
  };

  const handleInviteByUsername = async (username: string, role: string) => {
    if (!hackathon) return false;
    try {
      const { hackathon: updated, awaitingFriend } = await api.inviteByUsername(hackathon.id, username, role);
      setHackathon(updated);
      addToast(
        awaitingFriend ? 'Friend request sent' : 'Invite sent',
        awaitingFriend
          ? `@${username} is not your friend yet. They get the team invite as soon as they accept your friend request.`
          : `@${username} was invited as ${role}. They can join from their Friends page.`
      );
      return true;
    } catch (err) {
      addToast('Could not invite', errorMessage(err), 'alert');
      return false;
    }
  };

  const handleRemove = async (operativeId: string) => {
    if (!hackathon) return;
    const op = hackathon.operatives.find((o) => o.id === operativeId);
    if (!op) return;
    const leaving = Boolean(me && op.userId === me.id);
    const question = leaving
      ? `Leave team ${hackathon.teamName}? You will lose access to ${hackathon.title}.`
      : `Remove ${op.name} from ${hackathon.teamName}?${op.userId ? ' They will lose access to this hackathon.' : ''}`;
    if (!confirm(question)) return;
    try {
      const result = await api.removeTeammate(hackathon.id, operativeId);
      if (result.left) {
        announceChange();
        navigate('/dashboard', { replace: true });
        return;
      }
      if (result.hackathon) setHackathon(result.hackathon);
      addToast('Teammate removed', `${op.name} is no longer on ${hackathon.teamName}.`, 'info');
    } catch (err) {
      addToast('Could not remove teammate', errorMessage(err), 'alert');
    }
  };

  const handleEmailTeam = async (note: string) => {
    if (!hackathon) return false;
    try {
      const { sent } = await api.emailTeam(hackathon.id, note);
      addToast('Update sent', `Emailed ${sent} ${sent === 1 ? 'person' : 'people'} on the team.`);
      return true;
    } catch (err) {
      addToast('Could not email the team', errorMessage(err), 'alert');
      return false;
    }
  };

  const handleDeleteHackathon = async () => {
    if (!hackathon) return;
    if (!confirm(`Delete "${hackathon.title}"? Its tasks and team list are removed for everyone on the team.`)) return;
    try {
      await api.deleteHackathon(hackathon.id);
      announceChange();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      addToast('Could not delete', errorMessage(err), 'alert');
    }
  };

  const handleLeave = () => {
    const mine = hackathon?.operatives.find((o) => me && o.userId === me.id);
    if (mine) handleRemove(mine.id);
  };

  const retry = () => {
    setLoadError(null);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-paper">
        <Navbar />
        <main className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <PageSkeleton layout="detail" label="Loading hackathon" />
        </main>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-dvh bg-paper">
        <Navbar />
        <ErrorScreen variant="inline" error={loadError} onRetry={retry} home={{ to: '/dashboard', label: 'Back to all hackathons' }} />
      </div>
    );
  }

  if (!hackathon) {
    return (
      <div className="min-h-dvh bg-paper">
        <Navbar />
        <ErrorScreen
          variant="inline"
          kind="not-found"
          title="Hackathon not found"
          message="It may have been deleted, the link may be wrong, or you are no longer on its team."
          home={{ to: '/dashboard', label: 'Back to all hackathons' }}
        />
      </div>
    );
  }

  const meta = STATUS_META[hackathon.status];
  const overdue = isOverdue(hackathon);
  const finished = hackathon.status === 'submitted' || hackathon.status === 'completed';
  const doneCount = hackathon.tasks.filter((t) => t.completed).length;
  const isOwner = hackathon.role !== 'member';
  const canEmail = Boolean(me && !me.isDemo);

  // Share of the kickoff → deadline window that has already passed
  const start = new Date(hackathon.kickoffDate).getTime();
  const end = hackathon.submissionDeadline ? new Date(hackathon.submissionDeadline).getTime() : null;
  const elapsed =
    end && end > start ? Math.min(100, Math.max(0, Math.round(((now - start) / (end - start)) * 100))) : null;
  const behind = elapsed !== null && !finished && hackathon.completion + 10 < elapsed;

  return (
    <div className="min-h-dvh bg-paper">
      <Navbar />

      <main className="max-w-6xl 2xl:max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <Link to="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-accent rounded">
          <ArrowLeft className="w-4 h-4" />
          All hackathons
        </Link>

        {/* Title and actions */}
        <div className="mt-4 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="min-w-0 max-w-3xl">
            {!isOwner && (
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-accent bg-accent-soft rounded-md px-2 py-1 mb-2">
                <Users className="w-3.5 h-3.5" />
                Shared with you
              </p>
            )}
            <h1 className="font-display text-3xl sm:text-[2.75rem] sm:leading-[1.1] font-semibold tracking-tight">
              {hackathon.title}
            </h1>
            <p className="mt-2 text-ink-2">
              {[`Team ${hackathon.teamName}`, hackathon.domain && `${hackathon.domain} track`, hackathon.mode && MODE_LABEL[hackathon.mode]].filter(Boolean).join(', ')}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="sr-only" htmlFor="status-select">
              Status
            </label>
            <Menu
              id="status-select"
              label="Status"
              value={hackathon.status}
              onChange={(v) => handleStatusChange(v as HackathonStatus)}
              options={(Object.keys(STATUS_META) as HackathonStatus[]).map((s) => ({ value: s, label: STATUS_META[s].label }))}
              className={`tap h-9 rounded-lg px-3 text-sm font-medium border-0 ${meta.badge}`}
              bare
            />
            <TeamChat kind="hackathon" id={hackathon.id} title={hackathon.title} people={hackathon.operatives.map((o) => ({ name: o.name, username: o.username }))} canModerate={isOwner} />
            {countdownTarget(hackathon) && (
              <button onClick={() => setCountdownOpen(true)} className="btn btn-secondary">
                <Timer className="w-4 h-4" />
                Countdown
              </button>
            )}
            <button onClick={() => setEditTab('basics')} className="btn btn-secondary">
              <Pencil className="w-4 h-4" />
              Edit details
            </button>
            {isOwner ? (
              <button onClick={handleDeleteHackathon} className="btn btn-danger" aria-label="Delete hackathon">
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            ) : (
              <button onClick={handleLeave} className="btn btn-danger">
                <LogOut className="w-4 h-4" />
                Leave team
              </button>
            )}
          </div>
        </div>

        {me && !finished && (
          <div className="mt-6 empty:hidden">
            <SetupList key={hackathon.id} hackathon={hackathon} canInvite={isOwner && canEmail}
              onEdit={(tab) => {
                // So what they add is on screen when the form closes
                if (tab === 'problem') showStage('plan');
                setEditTab(tab);
              }}
            />
          </div>
        )}

        {/* Time used vs work done */}
        <section
          aria-label="Progress against the deadline"
          className="mt-8 bg-surface border border-rule rounded-2xl px-5 py-5 grid gap-5 md:grid-cols-[1fr_1fr_auto] md:items-center"
        >
          <div>
            <div className="flex justify-between text-sm mb-2">
              <span className="text-ink-2">Time used</span>
              <span className="tabular-nums font-medium">{elapsed === null ? 'No deadline' : `${elapsed}%`}</span>
            </div>
            <div className="h-2 bg-sunken rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${overdue ? 'bg-danger' : 'bg-ink-2'}`}
                style={{ width: `${elapsed ?? 0}%` }}
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-sm mb-2">
              <span className="text-ink-2">
                Tasks done ({doneCount} of {hackathon.tasks.length})
              </span>
              <span className="tabular-nums font-medium">{hackathon.completion}%</span>
            </div>
            <div className="h-2 bg-sunken rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${hackathon.completion}%` }} />
            </div>
          </div>
          <div className="md:text-right md:pl-5 md:border-l md:border-rule">
            <p className="tabular-nums font-medium">{formatDate(hackathon.submissionDeadline)}</p>
            <p className={`text-sm ${overdue ? 'text-danger font-medium' : 'text-ink-3'}`}>
              {finished ? meta.label : describeDeadline(hackathon.submissionDeadline)}
            </p>
            {behind && !overdue && <p className="text-sm text-danger font-medium">Tasks are behind the clock</p>}
          </div>
        </section>

        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] items-start">
          <div className="space-y-6 min-w-0">
            <DeadlineAlert hackathons={[hackathon]} />
            <div role="tablist" aria-label="Stage of the hackathon" className="flex rounded-lg border border-rule-strong bg-surface p-0.5">
              {STAGES.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  id={`stage-${s.id}`}
                  aria-selected={stage === s.id}
                  aria-controls={`panel-${s.id}`}
                  tabIndex={stage === s.id ? 0 : -1}
                  onClick={() => showStage(s.id)}
                  onKeyDown={(e) => {
                    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const next = STAGES[(i + step + STAGES.length) % STAGES.length].id;
                    showStage(next);
                    document.getElementById(`stage-${next}`)?.focus();
                  }}
                  className={`tap flex-1 h-9 rounded-md text-sm cursor-pointer transition-colors ${
                    stage === s.id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:bg-sunken'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {/* All four stay on the page, so a half-typed note survives a look at another stage */}
            <div role="tabpanel" id="panel-plan" aria-labelledby="stage-plan" hidden={stage !== 'plan'} className="space-y-6">
            {/* Before kickoff, and while ideas are still being picked */}
            {(hackathon.status === 'not_started' || ((hackathon.ideas ?? []).length > 0 && !(hackathon.ideas ?? []).some((i) => i.chosen))) && (
              <IdeaBoard hackathon={hackathon} isOwner={isOwner} onChange={setHackathon} onToast={addToast} />
            )}

            <section aria-labelledby="ps-heading" className="bg-surface border border-rule rounded-2xl px-5 py-5">
              <div className="flex items-center justify-between gap-3">
                <h2 id="ps-heading" className="font-display text-lg font-semibold">
                  Problem statement
                </h2>
                {hackathon.psId && (
                  <span className="text-xs font-medium text-ink-2 bg-sunken rounded-md px-2 py-1">{hackathon.psId}</span>
                )}
              </div>
              {problemStatementOf(hackathon) ? (
                <p className="mt-3 text-ink leading-relaxed max-w-prose whitespace-pre-line">{problemStatementOf(hackathon)}</p>
              ) : (
                <>
                  <p className="mt-2 text-sm text-ink-3">Nothing here yet. Add it once the organisers release it.</p>
                  <button type="button" onClick={() => setEditTab('problem')} className="btn btn-secondary mt-3">
                    Add problem statement
                  </button>
                </>
              )}
            </section>

            </div>

            <div role="tabpanel" id="panel-build" aria-labelledby="stage-build" hidden={stage !== 'build'} className="space-y-6">
            <section aria-labelledby="tasks-heading" className="bg-surface border border-rule rounded-2xl">
              <div className="flex items-baseline justify-between gap-3 px-5 pt-5 pb-3 border-b border-rule">
                <h2 id="tasks-heading" className="font-display text-lg font-semibold">
                  Tasks
                </h2>
                <span className="text-sm text-ink-3">Progress is weighted by task size</span>
              </div>
              <StarterTasks
                key={`starter-${hackathon.tasks.length}`}
                hackathon={hackathon}
                onAdd={(picked) =>
                  save(
                    {
                      tasks: [
                        ...hackathon.tasks,
                        ...picked.map((t) => ({
                          id: `t-${generateId()}`,
                          title: t.title,
                          completed: false,
                          weight: t.weight,
                          dueDate: t.dueDate,
                          ...assigneeFields(null),
                        })),
                      ],
                    },
                    ['Tasks added', `${picked.length} suggested ${picked.length === 1 ? 'task was' : 'tasks were'} added.`]
                  )
                }
              />
              <TaskChecklist
                hackathonId={hackathon.id}
                deadline={hackathon.submissionDeadline}
                openCommentsFor={new URLSearchParams(window.location.search).get('comments')}
                tasks={hackathon.tasks.filter((t) => !removing.includes(t.id))}
                operatives={hackathon.operatives}
                onToggleTask={handleToggleTask}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
                onStuck={(taskId, stuck) =>
                  void api
                    .setStuck(hackathon.id, taskId, stuck)
                    .then(setHackathon)
                    .catch((err) => addToast('Could not save', errorMessage(err), 'alert'))
                }
              />
            </section>

            {!finished && <FreeTimePanel hackathon={hackathon} onToast={addToast} />}

            <TeamActivityPanel hackathon={hackathon} />
            </div>

            <div role="tabpanel" id="panel-submit" aria-labelledby="stage-submit" hidden={stage !== 'submit'} className="space-y-6">
            <SubmissionChecklist
              key={`sub-${hackathon.version}`}
              hackathonId={hackathon.id}
              links={hackathon.submission}
              onSave={(submission) => save({ submission }, ['Links saved', 'The submission checklist was updated.'])}
            />

            <JudgingPanel hackathon={hackathon} onChange={(judging) => setHackathon((h) => (h ? { ...h, judging } : h))} onToast={addToast} />
            </div>

            <div role="tabpanel" id="panel-after" aria-labelledby="stage-after" hidden={stage !== 'after'} className="space-y-6">
            <ResultPanel
              key={`result-${hackathon.version}`}
              hackathonId={hackathon.id}
              userId={me?.id ?? null}
              result={hackathon.result}
              onSave={(result) => save({ result }, ['Result saved', 'It now counts in your stats.'])}
            />

            {(finished || overdue) && (
              <RetroPanel
                key={`retro-${hackathon.version}`}
                retro={hackathon.retro ?? { wentWell: '', change: '' }}
                onSave={(retro) => save({ retro }, ['Notes saved', 'Your team can read them on this page.'])}
              />
            )}
            </div>
          </div>

          <aside className="space-y-6">
            <DetailsPanel hackathon={hackathon} onEditDates={() => setEditTab('dates')} />
            <ProjectPanel hackathon={hackathon} onToast={addToast} />
            <DiscoverPanel
              hackathon={hackathon}
              isOwner={isOwner}
              isDemo={Boolean(me?.isDemo)}
              onListed={(listedEventId) => setHackathon((h) => (h ? { ...h, listedEventId } : h))}
              onToast={addToast}
            />
            <TeamPanel
              hackathon={hackathon}
              currentUserId={me?.id ?? null}
              canEmail={canEmail}
              onInvite={handleInvite}
              onInviteFriend={handleInviteFriend}
              onInviteByUsername={handleInviteByUsername}
              onRemove={handleRemove}
              onRoleChange={(operativeId, role) =>
                void api
                  .setTeammateRole(hackathon.id, operativeId, role)
                  .then((r) => setHackathon(r.hackathon))
                  .catch((err) => addToast('Could not change the role', errorMessage(err), 'alert'))
              }
            />
            {isOwner && canEmail && <CopyTeam hackathonId={hackathon.id} onCopied={setHackathon} />}
            <DiscordPanel kind="hackathon" id={hackathon.id} canConnect={isOwner && canEmail} />
            <MoneyPanel
              hackathon={hackathon}
              currentUserId={me?.id ?? null}
              isOwner={isOwner}
              onChange={(money) => setHackathon((h) => (h ? { ...h, money } : h))}
              onToast={addToast}
            />
            <RemindersPanel
              reminders={hackathon.reminders}
              hasDeadline={Boolean(hackathon.submissionDeadline)}
              canEmail={canEmail}
              onSave={(reminders) => save({ reminders })}
              onEmailTeam={handleEmailTeam}
            />
          </aside>
        </div>
      </main>

      {countdownOpen && <PitchCountdown hackathon={hackathon} onClose={closeCountdown} />}

      <HackathonFormModal
        isOpen={editTab !== null}
        tab={editTab ?? undefined}
        hackathon={hackathon}
        onClose={closeEdit}
        onSubmit={(updated) => void save(updated, ['Changes saved', `${updated.title} has been updated.`])}
      />

      <ToastContainer toasts={toasts} onRemoveToast={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  );
}
