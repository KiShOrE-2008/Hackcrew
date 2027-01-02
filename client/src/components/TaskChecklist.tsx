import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { CommentThread } from './CommentThread';
import { Attachments } from './Attachments';
import { DateTimePicker } from './ui/DateTimePicker';
import { Menu } from './ui/Menu';
import { TaskView, OperativeView } from '@/lib/types';
import { Check, LifeBuoy, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { getInitials, toDateTimeLocal } from '@/lib/utils';

export interface TaskDraft {
  title: string;
  weight: number;
  assigneeId: string | null;
  dueDate: string | null;
}

interface TaskChecklistProps {
  tasks: TaskView[];
  operatives: OperativeView[];
  onToggleTask: (taskId: string) => void;
  onAddTask: (draft: TaskDraft) => void;
  onUpdateTask: (taskId: string, changes: Pick<TaskDraft, 'assigneeId' | 'dueDate'>) => void;
  onDeleteTask: (taskId: string) => void;
  onStuck: (taskId: string, stuck: boolean) => void;
  // The hackathon, for comments on its tasks; a task whose comments start open (from a notification)
  hackathonId?: string;
  openCommentsFor?: string | null;
  // The submission deadline, marked in the due date calendar
  deadline?: string | null;
}

const WEIGHT_LABEL: Record<number, string> = { 1: 'Small', 2: 'Medium', 3: 'Large' };

/** Weight shown as 1–3 filled pips */
const WeightPips: React.FC<{ weight: number }> = ({ weight }) => (
  <span className="hidden sm:flex gap-0.5" title={`${WEIGHT_LABEL[weight] ?? weight} task`} aria-label={`Weight ${weight}`}>
    {[1, 2, 3].map((n) => (
      <span key={n} className={`w-1.5 h-3 rounded-sm ${n <= weight ? 'bg-ink-2' : 'bg-rule'}`} />
    ))}
  </span>
);

function DueChip({ task, now }: { task: TaskView; now: number }) {
  if (!task.dueDate) return null;
  const due = new Date(task.dueDate);
  const overdue = !task.completed && due.getTime() < now;
  return (
    <span
      className={`text-xs tabular-nums px-1.5 py-0.5 rounded-md shrink-0 ${
        overdue ? 'bg-danger-soft text-danger font-medium' : 'bg-sunken text-ink-2'
      }`}
      title={`Due ${due.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`}
    >
      {overdue ? 'Overdue ' : 'Due '}
      {due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
    </span>
  );
}

function AssigneeMenu({ id, value, operatives, onChange }: { id: string; value: string; operatives: OperativeView[]; onChange: (value: string) => void }) {
  return (
    <Menu
      id={id}
      label="Assigned to"
      value={value}
      onChange={onChange}
      options={[{ value: '', label: 'Unassigned' }, ...operatives.map((op) => ({ value: op.id, label: op.name, person: true }))]}
      className="w-auto flex-1 sm:flex-none sm:w-48"
    />
  );
}

export const TaskChecklist: React.FC<TaskChecklistProps> = ({
  tasks,
  operatives,
  onToggleTask,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  onStuck,
  hackathonId,
  openCommentsFor = null,
  deadline,
}) => {
  const [newTitle, setNewTitle] = useState('');
  // Comment counts per task, and the task whose thread is open
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [commentsFor, setCommentsFor] = useState<string | null>(openCommentsFor);
  useEffect(() => {
    if (!hackathonId) return;
    let live = true;
    api
      .commentCounts('hackathon', hackathonId)
      .then((c) => live && setCounts(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [hackathonId]);
  const [newWeight, setNewWeight] = useState(1);
  const [newAssignee, setNewAssignee] = useState('');
  const [newDue, setNewDue] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  // Captured once per mount so renders stay pure
  const [now] = useState(() => Date.now());
  const [editAssignee, setEditAssignee] = useState('');
  const [editDue, setEditDue] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddTask({
      title: newTitle.trim(),
      weight: newWeight,
      assigneeId: newAssignee || null,
      dueDate: newDue ? new Date(newDue).toISOString() : null,
    });
    setNewTitle('');
    setNewWeight(1);
    setNewDue('');
  };

  const startEdit = (task: TaskView) => {
    setEditingId(task.id);
    setEditAssignee(task.assigneeId ?? '');
    setEditDue(toDateTimeLocal(task.dueDate ?? null));
  };

  const saveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    onUpdateTask(editingId, {
      assigneeId: editAssignee || null,
      dueDate: editDue ? new Date(editDue).toISOString() : null,
    });
    setEditingId(null);
  };

  const assigneeOf = (task: TaskView) => operatives.find((o) => o.id === task.assigneeId);

  return (
    <div>
      {tasks.length === 0 ? (
        <p className="px-5 py-8 text-sm text-ink-2 text-center">
          No tasks yet. Break the build into a few pieces below so progress can be tracked.
        </p>
      ) : (
        <ul className="divide-y divide-rule">
          {tasks.map((task) => {
            const assignee = assigneeOf(task);
            return (
              <li key={task.id} className="group px-5 py-3">
                {/* On phones the title takes the whole first line and everything else goes under it */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1">
                  <label className="flex items-center gap-3 min-w-0 basis-full sm:basis-0 sm:flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={task.completed}
                      onChange={() => onToggleTask(task.id)}
                      className="peer sr-only"
                    />
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${
                        task.completed ? 'bg-ok border-ok text-white' : 'border-rule-strong bg-surface'
                      }`}
                      aria-hidden="true"
                    >
                      {task.completed && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-sm ${task.completed ? 'line-through text-ink-3' : 'text-ink'}`}>
                        {task.title}
                      </span>
                      {task.stuck && !task.completed && <span className="block text-xs font-medium text-danger">{task.stuck.by} is stuck on this</span>}
                    </span>
                  </label>

                  <div className="flex flex-1 sm:flex-none flex-wrap sm:flex-nowrap items-center justify-end gap-1 sm:gap-3 pl-8 sm:pl-0">
                  <span className="inline-flex mr-auto sm:mr-0">
                    <DueChip task={task} now={now} />
                  </span>
                  <WeightPips weight={task.weight} />
                  <span
                    className={`w-7 h-7 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 ${
                      assignee ? 'bg-sunken text-ink-2' : 'border border-dashed border-rule-strong text-ink-3'
                    }`}
                    title={assignee ? `Assigned to ${assignee.name}` : 'Unassigned'}
                  >
                    {assignee ? getInitials(assignee.name) : '?'}
                  </span>
                  {hackathonId && (
                    <button
                      onClick={() => setCommentsFor(commentsFor === task.id ? null : task.id)}
                      className={`icon-btn w-auto h-8 px-2 gap-1 text-xs ${
                        counts[task.id] ? '' : 'sm:opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                      }`}
                      aria-label={`Comments on ${task.title}${counts[task.id] ? `, ${counts[task.id]}` : ''}`}
                      aria-expanded={commentsFor === task.id}
                    >
                      <MessageSquare className="w-4 h-4" />
                      {counts[task.id] ? <span className="tabular-nums">{counts[task.id]}</span> : null}
                    </button>
                  )}
                  {!task.completed && (
                    <button
                      onClick={() => onStuck(task.id, !task.stuck)}
                      className={`icon-btn w-8 h-8 ${task.stuck ? 'text-danger' : 'sm:opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
                      aria-label={`I'm stuck: ${task.title}`}
                      aria-pressed={Boolean(task.stuck)}
                      title={task.stuck ? 'No longer stuck' : "I'm stuck: tell the team"}
                    >
                      <LifeBuoy className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => (editingId === task.id ? setEditingId(null) : startEdit(task))}
                    className="icon-btn w-8 h-8 sm:opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={`Change assignee or due date: ${task.title}`}
                    aria-expanded={editingId === task.id}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onDeleteTask(task.id)}
                    className="icon-btn w-8 h-8 sm:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-danger"
                    aria-label={`Delete task: ${task.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  </div>
                </div>

                {hackathonId && commentsFor === task.id && (
                  <div className="mt-3 ml-8 space-y-3">
                    <Attachments kind="hackathon" parentId={hackathonId} itemId={task.id} />
                    <CommentThread
                      kind="hackathon"
                      parentId={hackathonId}
                      itemId={task.id}
                      people={operatives.filter((o) => o.userId).map((o) => ({ name: o.name, username: o.username }))}
                      onCount={(n) => setCounts((c) => ({ ...c, [task.id]: n }))}
                    />
                  </div>
                )}

                {editingId === task.id && (
                  <form onSubmit={saveEdit} className="mt-3 ml-8 flex flex-wrap items-end gap-2">
                    <div>
                      <span className="field-label" aria-hidden="true">
                        Assigned to
                      </span>
                      <AssigneeMenu
                        id={`edit-assignee-${task.id}`}
                        value={editAssignee}
                        operatives={operatives}
                        onChange={setEditAssignee}
                      />
                    </div>
                    <div>
                      <span className="field-label" aria-hidden="true">
                        Due
                      </span>
                      <DateTimePicker id={`edit-due-${task.id}`} label="Due date" value={editDue} onChange={setEditDue} deadline={deadline} className="w-auto" />
                    </div>
                    <button type="submit" className="btn btn-primary">
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="btn btn-ghost">
                      Cancel
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={handleCreate} className="px-5 py-4 border-t border-rule bg-sunken/50 rounded-b-2xl space-y-2">
        <label htmlFor="new-task" className="sr-only">
          New task
        </label>
        <input
          id="new-task"
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a task, e.g. Record the demo video"
          className="field"
        />
        <div className="flex flex-wrap items-center gap-2">
          <fieldset className="flex flex-1 sm:flex-none rounded-lg border border-rule-strong bg-surface p-0.5">
            <legend className="sr-only">Size</legend>
            {Object.entries(WEIGHT_LABEL).map(([weight, name]) => (
              <label key={weight} className="tap flex flex-1 items-center justify-center cursor-pointer">
                <input
                  type="radio"
                  name="new-task-weight"
                  checked={newWeight === Number(weight)}
                  onChange={() => setNewWeight(Number(weight))}
                  className="peer sr-only"
                />
                <span className="w-full rounded-md px-3 py-1.5 text-center text-sm text-ink-2 transition-colors hover:bg-sunken peer-checked:bg-accent-soft peer-checked:font-medium peer-checked:text-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
                  {name}
                </span>
              </label>
            ))}
          </fieldset>
          <AssigneeMenu id="new-task-assignee" value={newAssignee} operatives={operatives} onChange={setNewAssignee} />
          <DateTimePicker id="new-task-due" label="Due date" value={newDue} onChange={setNewDue} deadline={deadline} className="w-auto flex-1 sm:flex-none" />
          <button type="submit" className="btn btn-primary ml-auto" disabled={!newTitle.trim()}>
            <Plus className="w-4 h-4" />
            Add task
          </button>
        </div>
      </form>
    </div>
  );
};
