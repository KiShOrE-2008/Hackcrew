/*
 * Talking to Discord: one call helper, checking that a command really comes from Discord, setting the bot up, and
 * posting the updates of a hackathon or project to its channel, and sending a person their notifications in private.
 * What the bot answers is in discord-bot.ts. The bot never reads channel messages: Discord sends its commands over
 * HTTP. Everything is off until DISCORD_BOT_TOKEN and DISCORD_PUBLIC_KEY are set.
 */
import { createPublicKey, verify } from 'node:crypto';
import type { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { env } from './env.js';
import type { DiscordChannelLink, HackathonDoc, ProjectDoc } from './models.js';
import { nameOf } from './push.js';
import { hit } from './rate-limit.js';
import type { TaskView } from '../../client/src/lib/types.js';

const TIMEOUT_MS = 4000;
const NO_EMBEDS = 1 << 2;
const EPHEMERAL = 1 << 6;
// View Channel, Send Messages and Send Messages in Threads: all the bot needs
const PERMISSIONS = String((1n << 10n) | (1n << 11n) | (1n << 38n));

export const discordReady = () => Boolean(env.discordBotToken && env.discordPublicKey);

export class DiscordError extends Error {
  constructor(
    readonly status: number,
    // Discord's own error number, such as 50001 for a channel the bot cannot see
    readonly code: number,
    description: string
  ) {
    super(description);
  }
}

/** Calls Discord's API. Interaction addresses hold a secret, so errors never include the address */
export async function discord<T>(method: string, path: string, body?: object): Promise<T> {
  const res = await fetch(`${env.discordApiUrl}${path}`, {
    method,
    headers: { Authorization: `Bot ${env.discordBotToken}`, 'User-Agent': 'DiscordBot (Hackcrew, 1.0)', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => null)) as (T & { code?: number; message?: string }) | null;
  if (!res.ok) throw new DiscordError(res.status, json?.code ?? 0, json?.message ?? `Discord answered ${res.status}`);
  return json as T;
}

/** Whether Discord signed this request: Ed25519 over the timestamp and the body exactly as it arrived */
export function isFromDiscord(raw: Buffer, signature: string | undefined, timestamp: string | undefined) {
  if (!env.discordPublicKey || !signature || !timestamp || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  try {
    // The fixed bytes in front turn the bare 32-byte key into the format Node reads
    const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(env.discordPublicKey, 'hex')]);
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    return verify(null, Buffer.concat([Buffer.from(timestamp), raw]), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

/** Text people typed, shown as typed: no formatting, links or mentions. Long text is cut */
export const plain = (text: string, max = 100) =>
  (text.length > max ? `${text.slice(0, max - 1)}…` : text).replace(/\s+/g, ' ').replace(/[\\*_~`|<>#[\]()@:-]/g, '\\$&');

/** A moment, which Discord shows in each reader's own time zone */
export const moment = (iso: string) => `<t:${Math.floor(new Date(iso).getTime() / 1000)}:f>`;

/** A button that sends its id back to the bot when pressed (see discord-bot.ts) */
export interface ActionButton {
  label: string;
  id: string;
  // Green instead of grey
  finish?: boolean;
}

/**
 * The fields of a message, with up to 20 buttons for the bot and one that opens Hackcrew. That one only appears on
 * a real site: nobody can open localhost from Discord
 */
export function messageFields(content: string, link?: { label: string; path: string }, actions: ActionButton[] = []) {
  // Discord takes at most 5 buttons in a row, and ids of up to 100 characters
  const usable = actions.filter((a) => a.id.length <= 100).slice(0, 20);
  const rows: object[] = [];
  for (let i = 0; i < usable.length; i += 5) {
    rows.push({ type: 1, components: usable.slice(i, i + 5).map((a) => ({ type: 2, style: a.finish ? 3 : 2, label: a.label.slice(0, 80), custom_id: a.id })) });
  }
  if (link && env.appUrl.startsWith('https://')) {
    rows.push({ type: 1, components: [{ type: 2, style: 5, label: link.label, url: `${env.appUrl}${link.path}` }] });
  }
  return { content: content.slice(0, 2000), allowed_mentions: { parse: [] }, ...(rows.length ? { components: rows } : {}) };
}

/** An answer only the person who sent the command sees */
export const privately = (fields: ReturnType<typeof messageFields>) => ({ ...fields, flags: EPHEMERAL | NO_EMBEDS });

export const sendToChannel = (channelId: string, fields: ReturnType<typeof messageFields>) =>
  discord('POST', `/channels/${channelId}/messages`, { ...fields, flags: NO_EMBEDS });

// --- Setting the bot up ----------------------------------------------------------------------------------------

const code = { type: 3, name: 'code', description: 'The code Hackcrew gave you', required: true };
const board = { type: 3, name: 'in', description: "Which hackathon or project (this channel's, if you leave it out)", max_length: 200, autocomplete: true };
const COMMANDS = [
  // Only people who can manage channels see /connect, unless the server's admin decides otherwise
  { name: 'connect', description: "Post a hackathon's or project's updates in this channel", options: [code], default_member_permissions: String(1 << 4), contexts: [0] },
  { name: 'link', description: 'Link your Hackcrew account', options: [code], contexts: [0, 1] },
  { name: 'deadlines', description: 'What is due next (only you see it)', contexts: [0, 1] },
  { name: 'tasks', description: 'Your tasks, and ones nobody has taken: finish or take them here (only you see it)', contexts: [0, 1] },
  {
    name: 'add',
    description: 'Add a task to a hackathon or project (only you see the answer)',
    options: [{ type: 3, name: 'title', description: 'What needs doing', required: true, max_length: 300 }, board],
    contexts: [0, 1],
  },
  { name: 'status', description: 'Progress, time left and who has what (only you see it)', options: [board], contexts: [0, 1] },
  { name: 'unlink', description: 'Unlink your Hackcrew account', contexts: [0, 1] },
];

let appId: string | undefined;

/**
 * The link that adds the bot to a server. The first time after a deploy it also registers the commands and tells
 * Discord where to send them, but only on a real https address, so a local server never takes over the live bot
 */
export async function botInviteUrl() {
  if (!appId) {
    const app = await discord<{ id: string; interactions_endpoint_url: string | null }>('GET', '/applications/@me');
    if (env.appUrl.startsWith('https://')) {
      await discord('PUT', `/applications/${app.id}/commands`, COMMANDS);
      const url = `${env.appUrl}/api/discord/interactions`;
      if (app.interactions_endpoint_url !== url) await discord('PATCH', '/applications/@me', { interactions_endpoint_url: url });
    }
    appId = app.id;
  }
  return `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: appId, scope: 'bot applications.commands', permissions: PERMISSIONS })}`;
}

// --- Private messages ------------------------------------------------------------------------------------------

/** The device key a person's private messages are stored under (see push.ts) */
export const personKey = (discordId: string) => `discord:${discordId}`;

/** Whether Discord will not deliver to this person: no server shared with the bot, messages switched off, or gone */
export const cannotMessage = (err: unknown) => err instanceof DiscordError && [10003, 10013, 50001, 50007, 50278].includes(err.code);

/** Sends one notification to the private chat; 'gone' when Discord will not deliver to this person any more */
export async function sendPrivately(chatId: string, message: { title: string; body: string; url: string }): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const body = message.body.split('\n').map((line) => plain(line, 500)).join('\n');
    await sendToChannel(chatId, messageFields(`**${plain(message.title, 200)}**\n${body}`, { label: 'Open in Hackcrew', path: message.url }));
    return 'sent';
  } catch (err) {
    if (cannotMessage(err)) return 'gone';
    console.error('Discord failed:', err instanceof Error ? err.message : err);
    return 'failed';
  }
}

// --- Channel updates -------------------------------------------------------------------------------------------

/** What Discord's refusal means for the team lead, or null when it may pass by itself */
export function channelProblem(err: unknown) {
  if (!(err instanceof DiscordError)) return null;
  if (err.code === 10003) return 'The channel was deleted.';
  if (err.code === 50001) return 'The bot is no longer in the server, or cannot see the channel.';
  if (err.code === 50013) return 'The bot is not allowed to send messages in the channel.';
  return null;
}

export type BoardKind = 'hackathon' | 'project';

export const boardPath = (kind: BoardKind, id: ObjectId) => `/${kind === 'hackathon' ? 'dashboard/hackathons' : 'projects'}/${id.toHexString()}`;

/** Sets or clears the channel's problem, if the board still has this channel */
async function markChannel(kind: BoardKind, _id: ObjectId, channelId: string, problem: string | null) {
  const { hackathons, projects } = await collections();
  const same = { _id, 'discord.channelId': channelId };
  const update = problem ? { $set: { 'discord.problem': problem } } : { $unset: { 'discord.problem': '' as const } };
  await (kind === 'hackathon' ? hackathons.updateOne(same, update) : projects.updateOne(same, update));
}

/** Posts an update to the channel of a hackathon or project, if it has one. Never throws; a refusal is kept for its lead */
export async function postUpdate(h: { _id: ObjectId; discord?: DiscordChannelLink }, content: string, kind: BoardKind = 'hackathon') {
  if (!h.discord || !discordReady()) return false;
  const { channelId } = h.discord;
  try {
    await sendToChannel(channelId, messageFields(content, { label: 'Open in Hackcrew', path: boardPath(kind, h._id) }));
    if (h.discord.problem) await markChannel(kind, h._id, channelId, null);
    return true;
  } catch (err) {
    const problem = channelProblem(err);
    if (problem) await markChannel(kind, h._id, channelId, problem).catch(() => {});
    else console.error('Discord failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

// Ticking a task off and on again does not fill the channel
const TASK_ONCE = { name: 'discord-task', max: 1, windowMs: 60 * 60 * 1000 };
const MAX_LISTED = 5;

/** Tells the channel what was just finished; `by` is only asked for when there is something to say */
async function postFinished(
  kind: BoardKind,
  doc: { _id: ObjectId; title: string; discord?: DiscordChannelLink },
  done: { id: string; title: string }[],
  left: number,
  by: () => Promise<string>
) {
  if (!doc.discord || !done.length || !discordReady()) return;
  try {
    const finished: typeof done = [];
    for (const t of done) if ((await hit(TASK_ONCE, `${doc._id.toHexString()}:${t.id}`)).allowed) finished.push(t);
    if (!finished.length) return;
    const [one, many] = kind === 'hackathon' ? ['task', 'tasks'] : ['card', 'cards'];
    const names = finished.slice(0, MAX_LISTED).map((t) => `**${plain(t.title)}**`);
    if (finished.length > MAX_LISTED) names.push(`${finished.length - MAX_LISTED} more`);
    const rest = left ? `${left} ${left === 1 ? one : many} left` : `every ${one} is done`;
    await postUpdate(doc, `✅ ${plain(await by())} finished ${names.join(', ')}.\n${plain(doc.title)}: ${rest}.`, kind);
  } catch (err) {
    // The task itself is saved; only the message is lost
    console.error('Discord failed:', err instanceof Error ? err.message : err);
  }
}

/** A hackathon's tasks that are done now and were not before */
export function postFinishedTasks(h: HackathonDoc, before: TaskView[], userId: ObjectId) {
  const wasDone = new Set(before.filter((t) => t.completed).map((t) => t.id));
  const done = h.tasks.filter((t) => t.completed && !wasDone.has(t.id));
  return postFinished('hackathon', h, done, h.tasks.filter((t) => !t.completed).length, () => nameOf(userId));
}

/** Cards of a project that just reached Done, moved there by a person or by GitHub */
export function postFinishedCards(p: ProjectDoc, cardIds: string[], by: string) {
  const done = p.tasks.filter((t) => cardIds.includes(t.id));
  return postFinished('project', p, done, p.tasks.filter((t) => t.column !== 'done').length, async () => by);
}
