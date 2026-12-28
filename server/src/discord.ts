/*
 * Talking to Discord: one call helper, checking that a command really comes from Discord, setting the bot up, and
 * posting a hackathon's updates to its channel. What the bot answers is in discord-bot.ts. The bot never reads
 * channel messages: Discord sends its commands over HTTP. Everything is off until DISCORD_BOT_TOKEN and
 * DISCORD_PUBLIC_KEY are set.
 */
import { createPublicKey, verify } from 'node:crypto';
import type { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { env } from './env.js';
import type { HackathonDoc } from './models.js';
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

/** The fields of a message. Buttons only appear on a real site: nobody can open localhost from Discord */
export function messageFields(content: string, button?: { label: string; path: string }) {
  return {
    content: content.slice(0, 2000),
    allowed_mentions: { parse: [] },
    ...(button && env.appUrl.startsWith('https://')
      ? { components: [{ type: 1, components: [{ type: 2, style: 5, label: button.label, url: `${env.appUrl}${button.path}` }] }] }
      : {}),
  };
}

/** An answer only the person who sent the command sees */
export const privately = (fields: ReturnType<typeof messageFields>) => ({ ...fields, flags: EPHEMERAL | NO_EMBEDS });

export const sendToChannel = (channelId: string, fields: ReturnType<typeof messageFields>) =>
  discord('POST', `/channels/${channelId}/messages`, { ...fields, flags: NO_EMBEDS });

// --- Setting the bot up ----------------------------------------------------------------------------------------

const code = { type: 3, name: 'code', description: 'The code Hackcrew gave you', required: true };
const COMMANDS = [
  // Only people who can manage channels see /connect, unless the server's admin decides otherwise
  { name: 'connect', description: "Post a hackathon's updates in this channel", options: [code], default_member_permissions: String(1 << 4), contexts: [0] },
  { name: 'link', description: 'Link your Hackcrew account', options: [code], contexts: [0, 1] },
  { name: 'deadlines', description: 'What is due next (only you see it)', contexts: [0, 1] },
  { name: 'tasks', description: 'Tasks and cards assigned to you (only you see it)', contexts: [0, 1] },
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

// --- Channel updates -------------------------------------------------------------------------------------------

/** What Discord's refusal means for the team lead, or null when it may pass by itself */
export function channelProblem(err: unknown) {
  if (!(err instanceof DiscordError)) return null;
  if (err.code === 10003) return 'The channel was deleted.';
  if (err.code === 50001) return 'The bot is no longer in the server, or cannot see the channel.';
  if (err.code === 50013) return 'The bot is not allowed to send messages in the channel.';
  return null;
}

/** Posts an update to the hackathon's channel, if it has one. Never throws; a refusal is kept for the team lead */
export async function postUpdate(h: Pick<HackathonDoc, '_id' | 'discord'>, content: string) {
  if (!h.discord || !discordReady()) return false;
  const { hackathons } = await collections();
  const same = { _id: h._id, 'discord.channelId': h.discord.channelId };
  try {
    await sendToChannel(h.discord.channelId, messageFields(content, { label: 'Open in Hackcrew', path: `/dashboard/hackathons/${h._id.toHexString()}` }));
    if (h.discord.problem) await hackathons.updateOne(same, { $unset: { 'discord.problem': '' } });
    return true;
  } catch (err) {
    const problem = channelProblem(err);
    if (problem) await hackathons.updateOne(same, { $set: { 'discord.problem': problem } }).catch(() => {});
    else console.error('Discord failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

// Ticking a task off and on again does not fill the channel
const TASK_ONCE = { name: 'discord-task', max: 1, windowMs: 60 * 60 * 1000 };
const MAX_LISTED = 5;

/** Tells the channel which tasks were just finished, and by whom */
export async function postFinishedTasks(h: HackathonDoc, before: TaskView[], userId: ObjectId) {
  if (!h.discord || !discordReady()) return;
  try {
    const wasDone = new Set(before.filter((t) => t.completed).map((t) => t.id));
    const finished: TaskView[] = [];
    for (const t of h.tasks.filter((x) => x.completed && !wasDone.has(x.id))) {
      if ((await hit(TASK_ONCE, `${h._id.toHexString()}:${t.id}`)).allowed) finished.push(t);
    }
    if (!finished.length) return;
    const left = h.tasks.filter((t) => !t.completed).length;
    const names = finished.slice(0, MAX_LISTED).map((t) => `**${plain(t.title)}**`);
    if (finished.length > MAX_LISTED) names.push(`${finished.length - MAX_LISTED} more`);
    await postUpdate(h, `✅ ${plain(await nameOf(userId))} finished ${names.join(', ')}.\n${plain(h.title)}: ${left ? `${left} ${left === 1 ? 'task' : 'tasks'} left` : 'every task is done'}.`);
  } catch (err) {
    // The task itself is saved; only the message is lost
    console.error('Discord failed:', err instanceof Error ? err.message : err);
  }
}
