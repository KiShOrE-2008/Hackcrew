import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { env } from '../env.js';
import { hit, tooMany } from '../rate-limit.js';
import { botUsername, ensureWebhook, TelegramError, webhookSecret } from '../telegram.js';
import { handleUpdate } from '../telegram-bot.js';
import { issueToken } from '../tokens.js';

const LINK_MINUTES = 15;
const LINK_LIMIT = { name: 'telegram-link', max: 20, windowMs: 60 * 60 * 1000 };

/** Telegram delivers messages here. Mounted before the API rate limit: all chats arrive from a few addresses */
export const telegramWebhookRouter = Router();

telegramWebhookRouter.post('/', async (req, res) => {
  const given = Buffer.from(req.get('x-telegram-bot-api-secret-token') ?? '');
  const expected = Buffer.from(webhookSecret());
  if (!env.telegramBotToken || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  // Telegram runs the method named in the answer, which saves a request back to it
  const reply = await handleUpdate(req.body);
  res.json(reply ? { method: 'sendMessage', ...reply } : {});
});

export const telegramRouter = Router();
telegramRouter.use(requireUser('Not signed in'));

// A one-time link that opens the bot and connects the chat to this account
telegramRouter.post('/link', async (_req, res) => {
  if (!env.telegramBotToken) {
    res.status(503).json({ error: 'The Telegram bot is not set up on this server yet.' });
    return;
  }
  const userId = currentUserId(res);
  const { allowed, retryAfter } = await hit(LINK_LIMIT, userId.toHexString());
  if (!allowed) {
    tooMany(res, retryAfter, 'Too many Telegram links');
    return;
  }
  let bot: string;
  try {
    [bot] = await Promise.all([botUsername(), ensureWebhook()]);
  } catch (err) {
    console.error('Telegram setup failed:', err instanceof Error ? err.message : err);
    // 401 and 404 are how Telegram answers a token it does not know
    const refused = err instanceof TelegramError && (err.code === 401 || err.code === 404);
    res.status(502).json({
      error: refused
        ? 'Telegram does not accept the bot token set on this server. Copy it again from @BotFather.'
        : err instanceof TelegramError
          ? `Telegram refused the bot setup: ${err.message}`
          : 'Telegram did not answer. Try again in a moment.',
    });
    return;
  }
  const token = await issueToken(userId, 'telegram_link', LINK_MINUTES * 60 * 1000);
  res.json({ url: `https://t.me/${bot}?start=${token}`, bot, minutes: LINK_MINUTES });
});
