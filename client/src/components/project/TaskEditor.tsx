import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { TaskFields } from '@/lib/api';
import { BoardColumn, ProjectTask, ProjectView, TaskPriority } from '@/lib/types';
import { BOARD_COLUMNS, TASK_PRIORITY_META, fromDateInput, timeAgo, toDateInput } from '@/lib/project';
import { Modal } from './Modal';
import { CommentThread } from '../CommentThread';
import { Attachments } from '../Attachments';
import { Menu } from '@/components/ui/Menu';
import { DateTimePicker } from '@/components/ui/DateTimePicker';

interface Props {
  task: ProjectTask;
  project: ProjectView;
  currentUserId: string | null;
  now: number;
  onClose: () => void;
  onSave: (changes: Partial<TaskFields>) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}

/** Every field of one card. Only changed fields are sent, so teammates editing other fields are not overwritten */
export const TaskEditor: React.FC<Props> = ({ task, project, currentUserId, now, onClose, onSave, onDelete }) => {
  const [title, setTitle] = useState(task.title);
  const [column, setColumn] = useState<BoardColumn>(task.column);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? '');
  const [dueDate, setDueDate] = useState(toDateInput(task.dueDate));
  const [milestoneId, setMilestoneId] = useState(task.milestoneId ?? '');
  const [notes, setNotes] = useState(task.notes);
  const [pullRequest, setPullRequest] = useState(task.pullRequest ? String(task.pullRequest) : '');
  const [busy, setBusy] = useState(false);

  const nameOf = (id: string | null) => project.members.find((m) => m.userId === id)?.name;
  const draft: TaskFields = {
    title: title.trim(),
    column,
    priority,
    assigneeId: assigneeId || null,
    // Keep the stored time when the picked day did not change
    dueDate: dueDate === toDateInput(task.dueDate) ? task.dueDate : fromDateInput(dueDate),
    milestoneId: milestoneId || null,
    notes,
    pullRequest: Number(pullRequest) > 0 ? Math.floor(Number(pullRequest)) : null,
  };
  const changes = Object.fromEntries(
    (Object.keys(draft) as (keyof TaskFields)[]).filter((k) => draft[k] !== (task[k] ?? null)).map((k) => [k, draft[k]])
  ) as Partial<TaskFields>;
  const changed = Object.keys(changes).length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title) return;
    if (!changed) return onClose();
    setBusy(true);
    const ok = await onSave(changes);
    setBusy(false);
    if (ok) onClose();
  };

  const handleDelete = async () => {
    if (!confirm(`Delete the card "${task.title}"?`)) return;
    setBusy(true);
    const ok = await onDelete();
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal title={task.number ? `Card C-${task.number}` : 'Card'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="px-6 py-6 space-y-4">
        <div>
          <label htmlFor="te-title" className="field-label">
            Title
          </label>
          <input id="te-title" required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} className="field" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="te-column" className="field-label">
              Column
            </label>
            <Menu
              id="te-column"
              label="Column"
              value={column}
              onChange={(v) => setColumn(v as BoardColumn)}
              options={BOARD_COLUMNS.map((c) => ({ value: c.id, label: c.label }))}
            />
          </div>
          <div>
            <label htmlFor="te-priority" className="field-label">
              Priority
            </label>
            <Menu
              id="te-priority"
              label="Priority"
              value={priority}
              onChange={(v) => setPriority(v as TaskPriority)}
              options={(Object.keys(TASK_PRIORITY_META) as TaskPriority[]).map((p) => ({ value: p, label: TASK_PRIORITY_META[p].label }))}
            />
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="te-assignee" className="field-label">
                Assignee
              </label>
              {currentUserId && assigneeId !== currentUserId && (
                <button type="button" onClick={() => setAssigneeId(currentUserId)} className="text-xs text-accent hover:underline mb-1.5">
                  Take it
                </button>
              )}
            </div>
            <Menu
              id="te-assignee"
              label="Assignee"
              value={assigneeId}
              onChange={setAssigneeId}
              options={[{ value: '', label: 'Unassigned' }, ...project.members.map((m) => ({ value: m.userId, label: m.userId === currentUserId ? `${m.name} (you)` : m.name, person: true }))]}
            />
          </div>
          <div>
            <label htmlFor="te-due" className="field-label">
              Due date
            </label>
            <DateTimePicker dateOnly id="te-due" label="Due date" value={dueDate} onChange={setDueDate} />
          </div>
        </div>
        {project.milestones.length > 0 && (
          <div>
            <label htmlFor="te-milestone" className="field-label">
              Milestone
            </label>
            <Menu
              id="te-milestone"
              label="Milestone"
              value={milestoneId}
              onChange={setMilestoneId}
              options={[{ value: '', label: 'None' }, ...project.milestones.map((m) => ({ value: m.id, label: m.done ? `${m.title} (reached)` : m.title }))]}
            />
          </div>
        )}
        {project.github && (
          <div>
            <label htmlFor="te-pull" className="field-label">
              Pull request on {project.github.repo}
            </label>
            {project.github.pulls.length > 0 ? (
              <Menu
                id="te-pull"
                label="Pull request"
                value={pullRequest}
                onChange={setPullRequest}
                options={[
                  { value: '', label: 'None' },
                  // Keep a linked number selectable even if it is no longer among the recent ones
                  ...(pullRequest && !project.github.pulls.some((p) => String(p.number) === pullRequest) ? [{ value: pullRequest, label: `#${pullRequest}` }] : []),
                  ...project.github.pulls.map((p) => ({ value: String(p.number), label: `#${p.number} ${p.title} (${p.state})` })),
                ]}
              />
            ) : (
              <input
                id="te-pull"
                type="number"
                min={1}
                inputMode="numeric"
                value={pullRequest}
                onChange={(e) => setPullRequest(e.target.value)}
                placeholder="Number, e.g. 12"
                className="field"
              />
            )}
            <p className="mt-1 text-xs text-ink-3">The card moves to Done when this pull request is merged.</p>
            {task.number && (
              <p className="mt-1 text-xs text-ink-3">
                Or finish it from a commit: put <code className="rounded bg-sunken px-1 py-0.5 text-ink-2">done C-{task.number}</code>{' '}
                in the message. Fixes, closes and resolves work too.
              </p>
            )}
          </div>
        )}
        <div>
          <label htmlFor="te-notes" className="field-label">
            Notes
          </label>
          <textarea
            id="te-notes"
            rows={4}
            maxLength={5000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Details, links, acceptance checks"
            className="field resize-y"
          />
        </div>

        <p className="text-xs text-ink-3">
          Added {timeAgo(task.createdAt, now)}
          {task.assigneeId && task.assignedBy && task.assignedAt && (
            <>
              {' · '}
              {task.assignedBy === task.assigneeId
                ? `${nameOf(task.assigneeId) ?? 'Someone'} took it ${timeAgo(task.assignedAt, now)}`
                : `assigned by ${nameOf(task.assignedBy) ?? 'a former collaborator'} ${timeAgo(task.assignedAt, now)}`}
            </>
          )}
          {task.completedAt && ` · done ${timeAgo(task.completedAt, now)}`}
        </p>

        <div className="flex items-center justify-between gap-2 pt-4 border-t border-rule">
          <button type="button" onClick={handleDelete} disabled={busy} className="btn btn-danger">
            <Trash2 className="w-4 h-4" />
            Delete
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn btn-ghost">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !draft.title}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </form>
      <section aria-labelledby="te-comments" className="px-6 pb-6 pt-4 border-t border-rule">
        <h3 id="te-comments" className="text-sm font-semibold mb-3">
          Files and comments
        </h3>
        <div className="mb-4">
          <Attachments kind="project" parentId={project.id} itemId={task.id} />
        </div>
        <CommentThread kind="project" parentId={project.id} itemId={task.id} people={project.members} />
      </section>
    </Modal>
  );
};
