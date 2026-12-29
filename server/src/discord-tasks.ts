/*
 * Working on tasks from Discord: /tasks, /add, /status and the Done and "I'll take it" buttons. A button only carries
 * ids, so every press checks again who pressed it and what they may change, and saves the same way as the website.
 */
import { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { type ActionButton, boardPath, type BoardKind, messageFields, moment, plain } from './discord.js';
import { changeTasks } from './hackathon-tasks.js';
import { accessFilter, computeCompletion, type HackathonDoc, type ProjectDoc } from './models.js';
import { addCard, changeCard } from './routes/project-board.js';
import { peopleOf, projectProgress, taskCreateSchema } from './routes/project-shared.js';
import { nameOf } from './push.js';
import { openTasksOf, relative } from './whats-next.js';

type Reply = ReturnType<typeof messageFields>;
type Channel = { id: string; parent_id?: string | null } | undefined;

// Lines kept few and short, so a full answer stays under Discord's 2,000 characters
const MAX_MINE = 8;
const MAX_FREE = 5;
const MAX_PEOPLE = 8;
const MAX_EACH = 2;
const MAX_TASKS = 500;
const ACTIVE_HACKATHON = ['not_started', 'in_progress'];
const ACTIVE_PROJECT = ['idea', 'building'];

// --- Which hackathon or project ------------------------------------------------------------------------------------

type Board = { kind: 'hackathon'; doc: HackathonDoc } | { kind: 'project'; doc: ProjectDoc };

const isActive = (b: Board) => (b.kind === 'hackathon' ? ACTIVE_HACKATHON : ACTIVE_PROJECT).includes(b.doc.status);
const valueOf = (b: Board) => `${b.kind}:${b.doc._id.toHexString()}`;

/** Everything the person can open, active ones first, then the most recently changed */
async function boardsOf(userId: ObjectId): Promise<Board[]> {
  const { hackathons, projects } = await collections();
  // The long parts are not needed, and this runs again with every letter typed after "in"
  const [h, p] = await Promise.all([
    hackathons.find(accessFilter(userId), { projection: { problemStatement: 0, ideas: 0, retro: 0 } }).toArray(),
    projects.find(accessFilter(userId), { projection: { description: 0, activity: 0, github: 0 } }).toArray(),
  ]);
  return [...h.map((doc) => ({ kind: 'hackathon' as const, doc })), ...p.map((doc) => ({ kind: 'project' as const, doc }))].sort(
    (a, b) => Number(isActive(b)) - Number(isActive(a)) || b.doc.updatedAt.getTime() - a.doc.updatedAt.getTime()
  );
}

/** In a thread, the channel it belongs to counts too */
const inChannel = (b: Board, channel: Channel) =>
  Boolean(channel && b.doc.discord && [channel.id, channel.parent_id].includes(b.doc.discord.channelId));

/** What Discord offers while someone fills in the "in" option */
export async function suggestBoards(userId: ObjectId, typed: string) {
  const wanted = typed.trim().toLowerCase();
  return (await boardsOf(userId))
    .filter((b) => b.doc.title.toLowerCase().includes(wanted))
    .slice(0, 25)
    .map((b) => ({ name: `${b.doc.title.slice(0, 80)} (${b.kind})`, value: valueOf(b) }));
}

/** The board a command is about: the one named, else this channel's, else the only active one. Otherwise, what to say */
async function pickBoard(userId: ObjectId, named: string, channel: Channel): Promise<Board | Reply> {
  const all = await boardsOf(userId);
  if (named) {
    const wanted = named.toLowerCase();
    const exact = all.filter((b) => valueOf(b) === named || b.doc.title.toLowerCase() === wanted);
    const found = exact.length ? exact : all.filter((b) => b.doc.title.toLowerCase().includes(wanted));
    if (found.length === 1) return found[0];
    if (found.length) return messageFields(`More than one matches ${plain(named)}. Pick it from the list Discord shows for \`in\`.`);
    return messageFields(`You have no hackathon or project called ${plain(named)}. Pick one from the list Discord shows for \`in\`.`);
  }
  const here = all.filter((b) => inChannel(b, channel));
  if (here.length === 1) return here[0];
  if (here.length) return messageFields('This channel is connected to more than one. Say which with the `in` option.');
  if (channel && (await isConnected(channel))) {
    return messageFields('You are not on this channel’s team in Hackcrew. Ask them to invite you, or choose one of yours with the `in` option.');
  }
  const active = all.filter(isActive);
  if (active.length === 1) return active[0];
  if (!all.length) return messageFields('You have no hackathon or project yet. Create one in Hackcrew first.', { label: 'Open Hackcrew', path: '/dashboard' });
  return messageFields('Say which hackathon or project with the `in` option: Discord lists yours as you type.');
}

async function isConnected(channel: NonNullable<Channel>) {
  const { hackathons, projects } = await collections();
  const filter = { 'discord.channelId': { $in: [channel.id, ...(channel.parent_id ? [channel.parent_id] : [])] } };
  const only = { projection: { _id: 1 } };
  return Boolean((await hackathons.findOne(filter, only)) || (await projects.findOne(filter, only)));
}

// --- Buttons ---------------------------------------------------------------------------------------------------------

type View = 'tasks' | 'status' | 'added';
const PRESS = /^(done|take):(tasks|status|added):(hackathon|project):([0-9a-f]{24}):(.+)$/;

const press = (what: 'done' | 'take', view: View, kind: BoardKind, boardId: ObjectId, taskId: string, label: string): ActionButton => ({
  id: `${what}:${view}:${kind}:${boardId.toHexString()}:${taskId}`,
  label,
  finish: what === 'done',
});

/** Finishes or takes a task; returns one line saying what happened */
async function change(what: 'done' | 'take', kind: BoardKind, boardId: ObjectId, taskId: string, userId: ObjectId): Promise<string> {
  const me = userId.toHexString();
  const filter = { _id: boardId, ...accessFilter(userId) };
  const gone = 'You can no longer open that one in Hackcrew.';
  const said = (title: string) => (what === 'done' ? `✅ Finished **${plain(title)}**.` : `🙌 **${plain(title)}** is yours now.`);

  if (kind === 'hackathon') {
    const result = await changeTasks(filter, userId, (h) => {
      const task = h.tasks.find((t) => t.id === taskId);
      if (!task) return 'That task was deleted.';
      if (task.completed) return `**${plain(task.title)}** is already done.`;
      if (what === 'done') return h.tasks.map((t) => (t === task ? { ...t, completed: true } : t));
      const place = h.operatives.find((o) => o.userId === me);
      if (!place) return 'You are not on the team list of that hackathon.';
      if (task.assigneeId === place.id) return `**${plain(task.title)}** is already yours.`;
      if (task.assigneeId) return `${plain(shown(task.assigneeName))} already took **${plain(task.title)}**.`;
      return h.tasks.map((t) => (t === task ? { ...t, assigneeId: place.id, assigneeName: place.name, assigneeAvatar: place.avatar } : t));
    });
    if (result === 'missing') return gone;
    if (result === 'busy') return 'Too many teammates are editing right now. Try again.';
    return 'stopped' in result ? result.stopped : said(result.doc.tasks.find((t) => t.id === taskId)!.title);
  }

  const { projects } = await collections();
  const task = (await projects.findOne(filter))?.tasks.find((t) => t.id === taskId);
  if (task?.column === 'done') return `**${plain(task.title)}** is already done.`;
  if (what === 'take' && task?.assigneeId === me) return `**${plain(task.title)}** is already yours.`;
  const actor = { _id: userId, name: await nameOf(userId) };
  const result = await changeCard(filter, actor, taskId, what === 'done' ? { column: 'done' } : { assigneeId: me }, what === 'take');
  return 'error' in result ? result.error : said(result.task.title);
}

/** Someone pressed a button: does it, and returns the message again as it is now. Null for an unknown button */
export async function pressed(customId: string, userId: ObjectId, channel: Channel, now: number): Promise<Reply | null> {
  const parts = PRESS.exec(customId);
  if (!parts) return null;
  const [, what, view, kind, id, taskId] = parts as unknown as [string, 'done' | 'take', View, BoardKind, string, string];
  const boardId = new ObjectId(id);
  const line = await change(what, kind, boardId, taskId, userId);
  if (view === 'tasks') return tasks(userId, channel, now, line);
  const board = await boardById(kind, boardId, userId);
  if (view === 'status' && board) return statusOf(board, now, line);
  // Taken from the answer to /add: it can be finished there too
  const open = board && openOf(board).find((t) => t.id === taskId);
  return messageFields(line, board ? link(board) : undefined, open ? [press('done', 'added', kind, boardId, taskId, 'Done')] : []);
}

async function boardById(kind: BoardKind, _id: ObjectId, userId: ObjectId): Promise<Board | null> {
  const { hackathons, projects } = await collections();
  const filter = { _id, ...accessFilter(userId) };
  if (kind === 'hackathon') {
    const doc = await hackathons.findOne(filter);
    return doc && { kind, doc };
  }
  const doc = await projects.findOne(filter);
  return doc && { kind, doc };
}

const link = (b: Board) => ({ label: 'Open in Hackcrew', path: boardPath(b.kind, b.doc._id) });

// --- What a board holds ----------------------------------------------------------------------------------------------

/** Unfinished tasks, soonest due first. `free`: nobody has it, and it is not parked in a project's backlog */
function openOf(b: Board) {
  const open =
    b.kind === 'hackathon'
      ? b.doc.tasks
          .filter((t) => !t.completed)
          .map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate ?? null, assigneeId: t.assigneeId ?? null, free: !t.assigneeId }))
      : b.doc.tasks
          .filter((t) => t.column !== 'done')
          .map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate, assigneeId: t.assigneeId, free: !t.assigneeId && t.column !== 'backlog' }));
  const time = (t: { dueDate: string | null }) => (t.dueDate ? Date.parse(t.dueDate) : Number.MAX_SAFE_INTEGER);
  return open.sort((x, y) => time(x) - time(y));
}

/** Someone invited by email can be listed under their address: never show it whole */
const shown = (name: string) => name.split('@')[0] || 'Someone';

/** The names behind assignee ids: places on a hackathon's team, or accounts on a project */
async function namesOf(b: Board): Promise<Map<string, string>> {
  if (b.kind === 'hackathon') return new Map(b.doc.operatives.map((o) => [o.id, shown(o.name)]));
  return new Map([...(await peopleOf([b.doc]))].map(([id, p]) => [id, shown(p.name)]));
}

// --- Commands --------------------------------------------------------------------------------------------------------

/** The person's open tasks, then ones nobody has taken: this channel's, or from everything active they are on */
export async function tasks(userId: ObjectId, channel: Channel, now: number, first?: string): Promise<Reply> {
  const [mine, all] = await Promise.all([openTasksOf(userId), boardsOf(userId)]);
  const here = all.filter((b) => inChannel(b, channel));
  const free = (here.length ? here : all.filter(isActive)).flatMap((b) =>
    openOf(b)
      .filter((t) => t.free)
      .map((t) => ({ ...t, board: b }))
  );
  const due = (iso: string | null) => (iso ? `, ${relative(iso, now)}` : '');
  const buttons: ActionButton[] = [];
  const lines: string[] = [];
  let n = 0;
  for (const t of mine.slice(0, MAX_MINE)) {
    lines.push(`**${++n}\\. ${plain(t.title, 60)}** · ${plain(t.source, 40)}${due(t.dueDate)}`);
    buttons.push(press('done', 'tasks', t.kind, t.parentId, t.id, `Done ${n}`));
  }
  if (!mine.length) lines.push('Nothing is assigned to you right now.');
  if (mine.length > MAX_MINE) lines.push(`…and ${mine.length - MAX_MINE} more.`);
  if (free.length) lines.push('', 'Nobody has taken:');
  for (const t of free.slice(0, MAX_FREE)) {
    lines.push(`**${++n}\\. ${plain(t.title, 60)}** · ${plain(t.board.doc.title, 40)}${due(t.dueDate)}`);
    buttons.push(press('take', 'tasks', t.board.kind, t.board.doc._id, t.id, `I'll take ${n}`));
  }
  if (free.length > MAX_FREE) lines.push(`…and ${free.length - MAX_FREE} more.`);
  return messageFields([...(first ? [first, ''] : []), ...lines].join('\n'), { label: 'Open my tasks', path: '/tasks' }, buttons);
}

export async function add(userId: ObjectId, title: string, named: string, channel: Channel): Promise<Reply> {
  const fields = taskCreateSchema.safeParse({ title });
  if (!fields.success) return messageFields('Give the task a title of up to 300 characters.');
  const board = await pickBoard(userId, named, channel);
  if (!('kind' in board)) return board;
  const { kind, doc } = board;
  const filter = { _id: doc._id, ...accessFilter(userId) };
  let id: string;
  if (kind === 'hackathon') {
    id = `t-${new ObjectId().toHexString()}`;
    const task = { id, title: fields.data.title, completed: false, weight: 1, assigneeId: null, assigneeName: 'Unassigned', assigneeAvatar: '', dueDate: null };
    const result = await changeTasks(filter, userId, (h) =>
      h.tasks.length >= MAX_TASKS ? `A hackathon can have up to ${MAX_TASKS} tasks.` : [...h.tasks, task]
    );
    if (result === 'missing') return messageFields('You can no longer open that hackathon in Hackcrew.');
    if (result === 'busy') return messageFields('Too many teammates are editing right now. Try again.');
    if ('stopped' in result) return messageFields(result.stopped);
  } else {
    const result = await addCard(filter, { _id: userId, name: await nameOf(userId) }, fields.data);
    if ('error' in result) return messageFields(result.error);
    id = result.task.id;
  }
  return messageFields(`Added **${plain(fields.data.title)}** to ${plain(doc.title)}. Nobody has it yet.`, link(board), [
    press('take', 'added', kind, doc._id, id, "I'll take it"),
  ]);
}

export async function status(userId: ObjectId, named: string, channel: Channel, now: number): Promise<Reply> {
  const board = await pickBoard(userId, named, channel);
  return 'kind' in board ? statusOf(board, now) : board;
}

async function statusOf(b: Board, now: number, first?: string): Promise<Reply> {
  const total = b.doc.tasks.length;
  const open = openOf(b);
  const [one, many] = b.kind === 'hackathon' ? ['task', 'tasks'] : ['card', 'cards'];
  const percent = b.kind === 'hackathon' ? computeCompletion(b.doc.tasks) : projectProgress(b.doc.tasks);
  const lines = [`**${plain(b.doc.title)}**`];
  if (total) {
    const full = Math.round(percent / 10);
    lines.push(`${'▰'.repeat(full)}${'▱'.repeat(10 - full)} ${percent}% · ${total - open.length} of ${total} ${total === 1 ? one : many} done`);
  } else {
    lines.push(`No ${many} yet. Add one with \`/add\`.`);
  }
  const end = b.kind === 'hackathon' ? b.doc.submissionDeadline : b.doc.targetDate;
  if (end) lines.push(`⏰ ${b.kind === 'hackathon' ? 'Due' : 'Target date'} ${relative(end, now)}: ${moment(end)}`);
  const late = open.filter((t) => t.dueDate && Date.parse(t.dueDate) < now).length;
  if (late) lines.push(`⚠️ ${late} ${late === 1 ? one : many} past the due date`);

  const names = await namesOf(b);
  const byPerson = new Map<string, string[]>();
  for (const t of open) if (t.assigneeId) byPerson.set(t.assigneeId, [...(byPerson.get(t.assigneeId) ?? []), t.title]);
  if (byPerson.size) lines.push('', 'Who has what:');
  for (const [id, titles] of [...byPerson].slice(0, MAX_PEOPLE)) {
    const rest = titles.length - MAX_EACH;
    lines.push(`**${plain(names.get(id) ?? 'Someone', 30)}** (${titles.length}): ${titles.slice(0, MAX_EACH).map((t) => plain(t, 40)).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`);
  }
  if (byPerson.size > MAX_PEOPLE) lines.push(`…and ${byPerson.size - MAX_PEOPLE} more people.`);

  const free = open.filter((t) => t.free);
  if (free.length) lines.push('', 'Nobody has taken:');
  free.slice(0, MAX_FREE).forEach((t, i) => lines.push(`**${i + 1}\\. ${plain(t.title, 60)}**${t.dueDate ? `, ${relative(t.dueDate, now)}` : ''}`));
  if (free.length > MAX_FREE) lines.push(`…and ${free.length - MAX_FREE} more.`);
  const buttons = free.slice(0, MAX_FREE).map((t, i) => press('take', 'status', b.kind, b.doc._id, t.id, `I'll take ${i + 1}`));
  return messageFields([...(first ? [first, ''] : []), ...lines].join('\n'), link(b), buttons);
}
