/*
 * The Discord bot's address for commands, a person's own Discord link, and the channel a hackathon or project posts
 * to. The channel parts are mounted on /api/hackathons and /api/projects, after their sign-in checks.
 */
import express, { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { type BoardKind, botInviteUrl, cannotMessage, discord, discordReady, DiscordError, isFromDiscord, personKey, sendPrivately } from '../discord.js';
import { handleInteraction } from '../discord-bot.js';
import { accessFilter } from '../models.js';
import { hit, tooMany } from '../rate-limit.js';
import { issueToken } from '../tokens.js';
import type { DiscordChannel, DiscordCode } from '../../../client/src/lib/types.js';

const CODE_MINUTES = 15;
const CODE_LIMIT = { name: 'discord-code', max: 20, windowMs: 60 * 60 * 1000 };

/** Mounted before the JSON parser, since the signature covers the exact bytes, and before the API rate limit */
export const discordWebhookRouter = Router();

discordWebhookRouter.post('/', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!isFromDiscord(raw, req.get('x-signature-ed25519'), req.get('x-signature-timestamp'))) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const answer = await handleInteraction(JSON.parse(raw.toString('utf8')));
  if (answer) res.json(answer);
  else res.status(202).end();
});

/** Makes a one-time code, with the link that adds the bot; or answers with what is wrong */
async function sendCode(res: Response, purpose: 'discord_link' | 'discord_channel', target: { hackathonId?: ObjectId; projectId?: ObjectId } = {}) {
  if (!discordReady()) {
    res.status(503).json({ error: 'The Discord bot is not set up on this server yet.' });
    return;
  }
  const userId = currentUserId(res);
  const { allowed, retryAfter } = await hit(CODE_LIMIT, userId.toHexString());
  if (!allowed) {
    tooMany(res, retryAfter, 'Too many Discord codes');
    return;
  }
  let inviteUrl: string;
  try {
    inviteUrl = await botInviteUrl();
  } catch (err) {
    console.error('Discord setup failed:', err instanceof Error ? err.message : err);
    const error =
      err instanceof DiscordError && err.status === 401
        ? 'Discord refused the bot token. Whoever runs this site needs to check DISCORD_BOT_TOKEN.'
        : err instanceof DiscordError && err.status === 400
          ? 'Discord could not verify this site. Whoever runs it needs to check DISCORD_PUBLIC_KEY.'
          : 'Discord did not answer. Try again in a moment.';
    res.status(502).json({ error });
    return;
  }
  const code = await issueToken(userId, purpose, CODE_MINUTES * 60 * 1000, target);
  res.set('Cache-Control', 'no-store').status(201).json({ code, inviteUrl, minutes: CODE_MINUTES } satisfies DiscordCode);
}

// --- A person's own link ---------------------------------------------------------------------------------------

export const discordRouter = Router();
discordRouter.use(requireUser('Not signed in'));

discordRouter.get('/', async (_req, res) => {
  const { users } = await collections();
  const user = await users.findOne({ _id: currentUserId(res) }, { projection: { discord: 1 } });
  res.json({ ready: discordReady(), name: user?.discord?.name ?? null });
});

discordRouter.post('/link', (_req, res) => sendCode(res, 'discord_link'));

discordRouter.delete('/link', async (_req, res) => {
  const userId = currentUserId(res);
  const { users, pushDevices } = await collections();
  await users.updateOne({ _id: userId }, { $unset: { discord: '' } });
  await pushDevices.deleteMany({ userId, kind: 'discord' });
  res.json({ ok: true });
});

const MESSAGES_LIMIT = { name: 'discord-messages', max: 10, windowMs: 60 * 60 * 1000 };
const CANNOT_MESSAGE =
  "Discord won't let the bot message you. Join a server the bot is in, and in that server's Privacy Settings allow direct messages. Then try again.";

// Turns private messages on: opens the chat and says hello there, so they are only on once one has arrived.
// They are turned off like any other device (routes/push.ts)
discordRouter.post('/messages', async (_req, res) => {
  if (!discordReady()) {
    res.status(503).json({ error: 'The Discord bot is not set up on this server yet.' });
    return;
  }
  const userId = currentUserId(res);
  const { users, pushDevices } = await collections();
  const me = (await users.findOne({ _id: userId }, { projection: { discord: 1 } }))?.discord;
  if (!me) {
    res.status(409).json({ error: 'Link your Discord first.' });
    return;
  }
  const { allowed, retryAfter } = await hit(MESSAGES_LIMIT, userId.toHexString());
  if (!allowed) {
    tooMany(res, retryAfter, 'Too many tries');
    return;
  }
  let chatId: string;
  let result: Awaited<ReturnType<typeof sendPrivately>>;
  try {
    chatId = (await discord<{ id: string }>('POST', '/users/@me/channels', { recipient_id: me.id })).id;
    result = await sendPrivately(chatId, {
      title: 'Private messages are on',
      body: 'Your Hackcrew notifications arrive here from now on. Choose which ones, or turn them off, in Hackcrew.',
      url: '/profile?section=notifications',
    });
  } catch (err) {
    if (!cannotMessage(err)) console.error('Discord failed:', err instanceof Error ? err.message : err);
    res.status(cannotMessage(err) ? 409 : 502).json({ error: cannotMessage(err) ? CANNOT_MESSAGE : 'Discord did not answer. Try again in a moment.' });
    return;
  }
  if (result !== 'sent') {
    res.status(result === 'gone' ? 409 : 502).json({ error: result === 'gone' ? CANNOT_MESSAGE : 'Discord did not answer. Try again in a moment.' });
    return;
  }
  await pushDevices.updateOne(
    { key: personKey(me.id) },
    { $set: { userId, kind: 'discord', chatId, label: `Discord messages to ${me.name}` }, $setOnInsert: { _id: new ObjectId(), createdAt: new Date() } },
    { upsert: true }
  );
  res.status(201).json({ ok: true });
});

// --- The channel of a hackathon or project ---------------------------------------------------------------------

const WORDS = {
  hackathon: { missing: 'Hackathon not found.', leadOnly: 'Only the team lead can connect a Discord channel.' },
  project: { missing: 'Project not found.', leadOnly: 'Only the owner of the project can connect a Discord channel.' },
};

function channelRouter(kind: BoardKind) {
  const router = Router();
  const find = async (id: string, filter: object, res: Response, error: string) => {
    const { hackathons, projects } = await collections();
    const query = ObjectId.isValid(id) && { _id: new ObjectId(id), ...filter };
    const doc = query && (await (kind === 'hackathon' ? hackathons.findOne(query) : projects.findOne(query)));
    if (!doc) res.status(404).json({ error });
    return doc || null;
  };
  const { missing, leadOnly } = WORDS[kind];

  router.get('/:id/discord', async (req, res) => {
    const doc = await find(req.params.id, accessFilter(currentUserId(res)), res, missing);
    if (!doc) return;
    const channel: DiscordChannel | null = doc.discord ? { name: doc.discord.channelName, problem: doc.discord.problem ?? null } : null;
    res.json({ ready: discordReady(), channel });
  });

  router.post('/:id/discord', async (req, res) => {
    const doc = await find(req.params.id, { ownerId: currentUserId(res) }, res, leadOnly);
    if (!doc) return;
    if (doc.expiresAt) {
      res.status(403).json({ error: 'Demo accounts cannot connect Discord. Create an account to use it.' });
      return;
    }
    await sendCode(res, 'discord_channel', kind === 'hackathon' ? { hackathonId: doc._id } : { projectId: doc._id });
  });

  router.delete('/:id/discord', async (req, res) => {
    const doc = await find(req.params.id, { ownerId: currentUserId(res) }, res, leadOnly);
    if (!doc) return;
    const { hackathons, projects } = await collections();
    const off = { $unset: { discord: '' as const } };
    await (kind === 'hackathon' ? hackathons.updateOne({ _id: doc._id }, off) : projects.updateOne({ _id: doc._id }, off));
    res.json({ ok: true });
  });
  return router;
}

export const discordChannelRouter = channelRouter('hackathon');
export const discordProjectChannelRouter = channelRouter('project');
