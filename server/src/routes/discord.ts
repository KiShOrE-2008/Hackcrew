/*
 * The Discord bot's address for commands, a person's own Discord link, and the channel a hackathon posts to.
 * The hackathon part is mounted on /api/hackathons after its sign-in check.
 */
import express, { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { botInviteUrl, discordReady, DiscordError, isFromDiscord } from '../discord.js';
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
async function sendCode(res: Response, purpose: 'discord_link' | 'discord_channel', hackathonId?: ObjectId) {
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
  const code = await issueToken(userId, purpose, CODE_MINUTES * 60 * 1000, { hackathonId });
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
  const { users } = await collections();
  await users.updateOne({ _id: currentUserId(res) }, { $unset: { discord: '' } });
  res.json({ ok: true });
});

// --- A hackathon's channel -------------------------------------------------------------------------------------

export const discordChannelRouter = Router();

async function find(id: string, filter: object, res: Response, error: string) {
  const { hackathons } = await collections();
  const doc = ObjectId.isValid(id) ? await hackathons.findOne({ _id: new ObjectId(id), ...filter }) : null;
  if (!doc) res.status(404).json({ error });
  return doc;
}
const LEAD_ONLY = 'Only the team lead can connect a Discord channel.';

discordChannelRouter.get('/:id/discord', async (req, res) => {
  const doc = await find(req.params.id, accessFilter(currentUserId(res)), res, 'Hackathon not found.');
  if (!doc) return;
  const channel: DiscordChannel | null = doc.discord ? { name: doc.discord.channelName, problem: doc.discord.problem ?? null } : null;
  res.json({ ready: discordReady(), channel });
});

discordChannelRouter.post('/:id/discord', async (req, res) => {
  const doc = await find(req.params.id, { ownerId: currentUserId(res) }, res, LEAD_ONLY);
  if (!doc) return;
  if (doc.expiresAt) {
    res.status(403).json({ error: 'Demo accounts cannot connect Discord. Create an account to use it.' });
    return;
  }
  await sendCode(res, 'discord_channel', doc._id);
});

discordChannelRouter.delete('/:id/discord', async (req, res) => {
  const doc = await find(req.params.id, { ownerId: currentUserId(res) }, res, LEAD_ONLY);
  if (!doc) return;
  const { hackathons } = await collections();
  await hackathons.updateOne({ _id: doc._id }, { $unset: { discord: '' } });
  res.json({ ok: true });
});
