/*
 * Talking to Telegram's Bot API: one call helper, sending notifications, and telling Telegram where to deliver
 * messages. What the bot answers is in telegram-bot.ts. Everything is off until TELEGRAM_BOT_TOKEN is set.
 */
import { createHash } from 'node:crypto';
import { env } from './env.js';
import { escapeHtml } from './mailer.js';

const TIMEOUT_MS = 5000;

export class TelegramError extends Error {
  constructor(
    readonly code: number,
    description: string
  ) {
    super(description);
  }
}

/** Calls a Bot API method. The token is part of the address, so errors never include the address */
export async function telegram<T>(method: string, body: object = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const res = await fetch(`${env.telegramApiUrl}/bot${env.telegramBotToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => null)) as { ok: boolean; result: T; description?: string } | null;
  if (!json?.ok) throw new TelegramError(res.status, json?.description ?? `Telegram answered ${res.status}`);
  return json.result;
}

/** The device key a connected chat is stored under (see push.ts) */
export const chatKey = (chatId: number) => `telegram:${chatId}`;

export interface TelegramReply {
  // Telegram's small HTML subset; anything people typed must go through escapeHtml
  html: string;
  button?: { label: string; path: string };
}

/** The sendMessage fields for a reply. Telegram refuses buttons to localhost, so those only appear on a real site */
export function messageFields(chatId: number | string, reply: TelegramReply) {
  return {
    chat_id: chatId,
    text: reply.html,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(reply.button && env.appUrl.startsWith('https://')
      ? { reply_markup: { inline_keyboard: [[{ text: reply.button.label, url: `${env.appUrl}${reply.button.path}` }]] } }
      : {}),
  };
}

/** Sends one notification; 'gone' when the person blocked the bot or deleted the chat */
export async function sendTelegram(key: string, message: { title: string; body: string; url: string }): Promise<'sent' | 'gone' | 'failed'> {
  try {
    await telegram(
      'sendMessage',
      messageFields(key.slice('telegram:'.length), {
        html: `<b>${escapeHtml(message.title)}</b>\n${escapeHtml(message.body)}`,
        button: { label: 'Open in Hackcrew', path: message.url },
      })
    );
    return 'sent';
  } catch (err) {
    if (err instanceof TelegramError && (err.code === 403 || /chat not found/i.test(err.message))) return 'gone';
    console.error('Telegram failed:', err instanceof Error ? err.message : err);
    return 'failed';
  }
}

let username: string | undefined;

/** The bot's @name, for the link that opens it */
export async function botUsername() {
  return (username ??= (await telegram<{ username: string }>('getMe')).username);
}

/** What Telegram must send with every webhook call. Made from the bot token, so there is no second secret to set */
export const webhookSecret = () => createHash('sha256').update(`hackcrew-webhook:${env.telegramBotToken}`).digest('hex');

const COMMANDS = [
  { command: 'deadlines', description: 'What is due next' },
  { command: 'tasks', description: 'Tasks and cards assigned to you' },
  { command: 'stop', description: 'Disconnect this chat' },
  { command: 'help', description: 'What this bot can do' },
];

let registered = false;

/**
 * Points Telegram at this site, the first time someone connects after a deploy. Only on a real https address:
 * in development index.ts asks Telegram for messages instead (startTelegramPolling)
 */
export async function ensureWebhook() {
  if (registered || !env.appUrl.startsWith('https://')) return;
  const url = `${env.appUrl}/api/telegram/webhook`;
  const current = await telegram<{ url: string }>('getWebhookInfo');
  if (current.url !== url) {
    // The webhook last: if either call fails, the next connect tries both again
    await telegram('setMyCommands', { commands: COMMANDS });
    await telegram('setWebhook', { url, secret_token: webhookSecret(), allowed_updates: ['message'], drop_pending_updates: true });
  }
  registered = true;
}
