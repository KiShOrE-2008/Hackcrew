/** Project milestones (mounted on projectsRouter, see projects.ts) */
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import type {
  Milestone,
} from '../../../client/src/lib/types.js';
import {
  MILESTONE_GONE,
  MAX_MILESTONES,
  milestoneCreateSchema,
  milestoneUpdateSchema,
  badRequest,
  notFound,
  accessibleById,
  currentActor,
  entry,
  logged,
  quote,
  fullView,
} from './project-shared.js';

export const milestonesRouter = Router();

// --- Milestones ---------------------------------------------------------------

milestonesRouter.post('/:id/milestones', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = milestoneCreateSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);
  const actor = await currentActor(res);
  const milestone: Milestone = { id: `ms-${new ObjectId().toHexString()}`, ...parsed.data, done: false, doneAt: null };
  const { projects } = await collections();
  const doc = await projects.findOneAndUpdate(
    { $and: [filter, { [`milestones.${MAX_MILESTONES - 1}`]: { $exists: false } }] },
    {
      $push: { milestones: milestone, ...logged(entry(actor, `added the milestone ${quote(milestone.title)}`)) },
      $set: { updatedAt: new Date() },
    },
    { returnDocument: 'after' }
  );
  if (!doc) {
    const exists = await projects.findOne(filter, { projection: { _id: 1 } });
    if (!exists) return notFound(res);
    res.status(400).json({ error: `A project can have up to ${MAX_MILESTONES} milestones.` });
    return;
  }
  res.status(201).json({ project: await fullView(doc, actor._id) });
});

milestonesRouter.patch('/:id/milestones/:milestoneId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const parsed = milestoneUpdateSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);
  const actor = await currentActor(res);
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);
  const milestone = current.milestones.find((m) => m.id === req.params.milestoneId);
  if (!milestone) {
    res.status(404).json({ error: MILESTONE_GONE });
    return;
  }

  const changes = parsed.data;
  const set: Record<string, unknown> = { updatedAt: new Date() };
  for (const [key, value] of Object.entries(changes)) set[`milestones.$[m].${key}`] = value;
  const title = changes.title ?? milestone.title;
  let text = `updated the milestone ${quote(title)}`;
  if (changes.done !== undefined && changes.done !== milestone.done) {
    set['milestones.$[m].doneAt'] = changes.done ? new Date().toISOString() : null;
    text = changes.done ? `reached the milestone ${quote(title)}` : `reopened the milestone ${quote(title)}`;
  }
  const doc = await projects.findOneAndUpdate(
    { $and: [filter, { 'milestones.id': milestone.id }] },
    { $set: set, $push: logged(entry(actor, text)) },
    { arrayFilters: [{ 'm.id': milestone.id }], returnDocument: 'after' }
  );
  if (!doc) {
    res.status(404).json({ error: MILESTONE_GONE });
    return;
  }
  res.json({ project: await fullView(doc, actor._id) });
});

// Deleting a milestone keeps its cards; they just no longer belong to it
milestonesRouter.delete('/:id/milestones/:milestoneId', async (req, res) => {
  const filter = accessibleById(req.params.id, res);
  if (!filter) return notFound(res);
  const actor = await currentActor(res);
  const { projects } = await collections();
  const current = await projects.findOne(filter);
  if (!current) return notFound(res);
  const milestone = current.milestones.find((m) => m.id === req.params.milestoneId);
  if (!milestone) {
    res.status(404).json({ error: MILESTONE_GONE });
    return;
  }
  const doc = await projects.findOneAndUpdate(
    filter,
    {
      $pull: { milestones: { id: milestone.id } },
      $set: { 'tasks.$[t].milestoneId': null, updatedAt: new Date() },
      $push: logged(entry(actor, `deleted the milestone ${quote(milestone.title)}`)),
    },
    { arrayFilters: [{ 't.milestoneId': milestone.id }], returnDocument: 'after' }
  );
  if (!doc) return notFound(res);
  res.json({ project: await fullView(doc, actor._id) });
});
