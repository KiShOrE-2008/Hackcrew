/* Changing a hackathon's tasks, the same way from the website and from Discord */
import type { Filter, ObjectId } from 'mongodb';
import { collections } from './db.js';
import { postFinishedTasks } from './discord.js';
import { computeCompletion, type HackathonDoc } from './models.js';
import type { TaskView } from '../../client/src/lib/types.js';

/** Matches the stored edit version; documents saved before versions existed count as version 0 */
export function atVersion(version: number | undefined): Filter<HackathonDoc> {
  return !version ? { $or: [{ version: 0 }, { version: { $exists: false } }] } : { version };
}

/**
 * Records when each task was ticked off and by whom, for the activity heatmap. Clients never send these: a task
 * that was already done keeps its stamp, one that has just been ticked gets now and the person saving, and one
 * that is not done has none
 */
export function stampTasks(next: TaskView[], previous: TaskView[], userId: ObjectId): TaskView[] {
  const now = new Date().toISOString();
  return next.map((sent) => {
    const before = previous.find((p) => p.id === sent.id);
    // The cry for help is the server's to keep, and ends when the task is done
    const { stuck: _stuck, ...rest } = sent;
    const t = before?.stuck && !sent.completed ? { ...rest, stuck: before.stuck } : rest;
    if (!t.completed) return { ...t, completedAt: null, completedBy: null };
    if (before?.completed) return { ...t, completedAt: before.completedAt ?? null, completedBy: before.completedBy ?? null };
    return { ...t, completedAt: now, completedBy: userId.toHexString() };
  });
}

/**
 * Changes the tasks on their own, trying again when a teammate saved at the same moment. `change` gets the latest
 * hackathon and returns the new tasks, or a text saying why nothing should change
 */
export async function changeTasks(
  filter: Filter<HackathonDoc>,
  userId: ObjectId,
  change: (doc: HackathonDoc) => TaskView[] | string
): Promise<{ doc: HackathonDoc } | { stopped: string } | 'missing' | 'busy'> {
  const { hackathons } = await collections();
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await hackathons.findOne(filter);
    if (!current) return 'missing';
    const next = change(current);
    if (typeof next === 'string') return { stopped: next };
    const tasks = stampTasks(next, current.tasks, userId);
    const doc = await hackathons.findOneAndUpdate(
      // $and keeps the access check and the version check separate (both use $or)
      { $and: [filter, atVersion(current.version)] },
      { $set: { tasks, completion: computeCompletion(tasks), updatedAt: new Date() }, $inc: { version: 1 } },
      { returnDocument: 'after' }
    );
    if (doc) {
      await postFinishedTasks(doc, current.tasks, userId);
      return { doc };
    }
  }
  return 'busy';
}
