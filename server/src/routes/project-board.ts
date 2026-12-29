/** The project board: adding, moving, editing and deleting cards (mounted on projectsRouter, see projects.ts) */
import { Router } from 'express';
import { ObjectId, type Filter } from 'mongodb';
import type { z } from 'zod';
import { collections } from '../db.js';
import { deleteItemData } from '../cleanup.js';
import { type ProjectDoc } from '../models.js';
import { postFinishedCards } from '../discord.js';
import { notifyUser } from '../push.js';
import type {
  ProjectActivity,
  ProjectTask,
} from '../../../client/src/lib/types.js';
import {
  type Actor,
  NOT_FOUND,
  TASK_GONE,
  MILESTONE_GONE,
  MAX_TASKS,
  COLUMN_LABEL,
  taskCreateSchema,
  taskUpdateSchema,
  badRequest,
  notFound,
  accessibleById,
  currentActor,
  entry,
  githubEntry,
  githubOf,
  logged,
  quote,
  teamIds,
  nextCardNumber,
  peopleOf,
  fullView,
} from './project-shared.js';

export const boardRouter = Router();

// --- Board ------------------------------------------------------------------

/** Checks a card's assignee and milestone against the project; returns an error message or null */
function checkTaskRefs(doc: ProjectDoc, fields: { assigneeId?: string | null; milestoneId?: string | null }) {
  if (fields.assigneeId && !teamIds(doc).has(fields.assigneeId)) return 'Cards can only be assigned to people on the project.';
  if (fields.milestoneId && !doc.milestones.some((m) => m.id === fields.milestoneId)) return MILESTONE_GONE;
  return null;
}

type CardResult = { doc: ProjectDoc; task: ProjectTask } | { status: 400 | 404 | 409; error: string };
const MISSING = { status: 404 as const, error: NOT_FOUND };

/** Adds a card for someone the filter gives access to; the website and Discord both use it */
export async function addCard(filter: Filter<ProjectDoc>, actor: Actor, fields: z.infer<typeof taskCreateSchema>): Promise<CardResult> {
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return MISSING;
  const refError = checkTaskRefs(current, fields);
  if (refError) return { status: 400, error: refError };

  const now = new Date().toISOString();
  const assignee = fields.assigneeId;
  // Added for a pull request that is already merged: nothing left to do on it
  const merged = githubOf(current)?.pulls.some((p) => p.number === fields.pullRequest && p.state === 'merged');
  const column = merged ? 'done' : fields.column;
  const task: ProjectTask = {
    id: `pt-${new ObjectId().toHexString()}`,
    number: await nextCardNumber(current),
    ...fields,
    createdAt: now,
    column,
    completedAt: column === 'done' ? now : null,
    assignedBy: assignee ? actor._id.toHexString() : null,
    assignedAt: assignee ? now : null,
  };
  const people = assignee ? await peopleOf([current]) : null;
  const assigneeName = assignee ? (people!.get(assignee)?.name ?? 'someone') : null;
  const text =
    `added ${quote(task.title)}` +
    (assignee ? (assignee === actor._id.toHexString() ? ' and took it' : ` and assigned it to ${assigneeName}`) : '');

  const doc = await projects.findOneAndUpdate(
    { $and: [filter, { [`tasks.${MAX_TASKS - 1}`]: { $exists: false } }] },
    { $push: { tasks: task, ...logged(entry(actor, text)) }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!doc) return { status: 400, error: `A project can have up to ${MAX_TASKS} cards. Delete finished ones to add more.` };
  if (assignee && assignee !== actor._id.toHexString()) await notifyAssigned(assignee, actor, doc, task.title);
  if (column === 'done') await postFinishedCards(doc, [task.id], actor.name);
  return { doc, task };
}

/**
 * Moves, assigns, renames or edits one card, with its history. With `onlyIfFree` nothing changes when someone else
 * already has the card or it is done, even if that happened a moment ago
 */
export async function changeCard(
  filter: Filter<ProjectDoc>,
  actor: Actor,
  taskId: string,
  changes: z.infer<typeof taskUpdateSchema>,
  onlyIfFree = false
): Promise<CardResult> {
  const me = actor._id.toHexString();
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return MISSING;
  const task = current.tasks.find((t) => t.id === taskId);
  if (!task) return { status: 404, error: TASK_GONE };
  const refError = checkTaskRefs(current, changes);
  if (refError) return { status: 400, error: refError };

  const now = new Date().toISOString();
  const set: Record<string, unknown> = { updatedAt: new Date() };
  for (const [key, value] of Object.entries(changes)) set[`tasks.$[t].${key}`] = value;
  const history: ProjectActivity[] = [];
  const title = changes.title ?? task.title;

  if (changes.column && changes.column !== task.column) {
    set['tasks.$[t].completedAt'] = changes.column === 'done' ? now : null;
    history.push(
      entry(actor, changes.column === 'done' ? `completed ${quote(title)}` : `moved ${quote(title)} to ${COLUMN_LABEL[changes.column]}`)
    );
  }
  if (changes.assigneeId !== undefined && changes.assigneeId !== task.assigneeId) {
    set['tasks.$[t].assignedBy'] = changes.assigneeId ? me : null;
    set['tasks.$[t].assignedAt'] = changes.assigneeId ? now : null;
    if (!changes.assigneeId) history.push(entry(actor, `unassigned ${quote(title)}`));
    else if (changes.assigneeId === me) history.push(entry(actor, `took ${quote(title)}`));
    else {
      const name = (await peopleOf([current])).get(changes.assigneeId)?.name ?? 'someone';
      history.push(entry(actor, `assigned ${quote(title)} to ${name}`));
    }
  }
  if (changes.title && changes.title !== task.title) history.push(entry(actor, `renamed ${quote(task.title)} to ${quote(changes.title)}`));
  // Linking a pull request that is already merged finishes the card straight away
  const merged =
    changes.pullRequest && changes.pullRequest !== task.pullRequest
      ? githubOf(current)?.pulls.find((p) => p.number === changes.pullRequest && p.state === 'merged')
      : undefined;
  if (merged && (changes.column ?? task.column) !== 'done') {
    set['tasks.$[t].column'] = 'done';
    set['tasks.$[t].completedAt'] = merged.mergedAt ?? now;
    history.push(githubEntry(`moved ${quote(title)} to Done: pull request #${merged.number} is merged`));
  }
  const otherChanged = (['notes', 'priority', 'dueDate', 'milestoneId', 'pullRequest'] as const).some(
    (k) => changes[k] !== undefined && changes[k] !== (task[k] ?? null)
  );
  if (otherChanged && history.length === 0) history.push(entry(actor, `updated ${quote(title)}`));

  const card: Filter<ProjectDoc> = onlyIfFree
    ? { tasks: { $elemMatch: { id: task.id, assigneeId: null, column: { $ne: 'done' as const } } } }
    : { 'tasks.id': task.id };
  const doc = await projects.findOneAndUpdate(
    { $and: [filter, card] },
    { $set: set, ...(history.length ? { $push: logged(...history) } : {}) },
    { arrayFilters: [{ 't.id': task.id }], returnDocument: 'after' }
  );
  const saved = doc?.tasks.find((t) => t.id === task.id);
  if (!doc || !saved) return onlyIfFree ? { status: 409, error: 'Someone else already took that card, or it is done.' } : { status: 404, error: TASK_GONE };
  if (changes.assigneeId && changes.assigneeId !== task.assigneeId && changes.assigneeId !== me) {
    await notifyAssigned(changes.assigneeId, actor, doc, title);
  }
  if (saved.column === 'done' && task.column !== 'done') await postFinishedCards(doc, [task.id], actor.name);
  return { doc, task: saved };
}

boardRouter.post('/:id/tasks', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = taskCreateSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);
  const actor = await currentActor(res);
  const result = await addCard(filter, actor, parsed.data);
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json({ project: await fullView(result.doc, actor._id), task: result.task });
});

// Move, assign, rename or edit one card
boardRouter.patch('/:id/tasks/:taskId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = taskUpdateSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);
  const actor = await currentActor(res);
  const result = await changeCard(filter, actor, req.params.taskId, parsed.data);
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ project: await fullView(result.doc, actor._id) });
});

/** Tells someone a teammate gave them a card */
async function notifyAssigned(assigneeId: string, actor: { name: string }, project: ProjectDoc, title: string) {
  if (!ObjectId.isValid(assigneeId)) return;
  await notifyUser(new ObjectId(assigneeId), {
    topic: 'tasks',
    title: `${actor.name} assigned you a card`,
    body: `${title} · ${project.title}`,
    url: `/projects/${project._id.toHexString()}`,
  });
}

boardRouter.delete('/:id/tasks/:taskId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const actor = await currentActor(res);
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);
  const task = current.tasks.find((t) => t.id === req.params.taskId);
  if (!task) {
    res.status(404).json({ error: TASK_GONE });
    return;
  }
  const doc = await projects.findOneAndUpdate(
    filter,
    {
      $pull: { tasks: { id: task.id } },
      $push: logged(entry(actor, `deleted ${quote(task.title)}`)),
      $set: { updatedAt: new Date() },
    },
    { returnDocument: 'after' }
  );
  if (!doc) return notFound(res);
  await deleteItemData(doc._id, [task.id]);
  res.json({ project: await fullView(doc, actor._id) });
});
