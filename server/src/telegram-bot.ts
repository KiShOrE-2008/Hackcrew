/*
 * What the Telegram bot answers. A chat is connected to an account by opening the one-time link from
 * Profile -> Notifications; it is then stored as one of the account's notification devices (push.ts), so topic
 * switches, the device list, "sign out of all devices" and account deletion all apply to it.
 */
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from './db.js';
import { env } from './env.js';
import { escapeHtml } from './mailer.js';
import { hit } from './rate-limit.js';
import { chatKey, messageFields, telegram, TelegramError, type TelegramReply } from './telegram.js';
import { consumeToken } from './tokens.js';
import { deadlinesOf, MAX_LINES, openTasksOf, openTasksText, relative } from './whats-next.js';

const CHAT_LIMIT = { name: 'telegram-chat', max: 30, windowMs: 60 * 1000 };

const updateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      text: z.string().optional(),
      chat: z.object({ id: z.number(), type: z.string() }),
      from: z.object({ username: z.string().optional(), first_name: z.string().optional() }).optional(),
    })
    .optional(),
});
type Message = NonNullable<z.infer<typeof updateSchema>['message']>;

const HELP = `/deadlines: what is due next
/tasks: tasks and cards assigned to you
/stop: disconnect this chat`;

const NOT_CONNECTED: TelegramReply = {
  html: 'This chat is not connected to a Hackcrew account yet. In Hackcrew, open <b>Profile → Notifications</b> and choose <b>Connect Telegram</b>.',
  button: { label: 'Open Hackcrew', path: '/profile?section=notifications' },
};

const clip = (text: string) => escapeHtml(text.length > 80 ? `${text.slice(0, 79)}…` : text);

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';

const more = (total: number) => (total > MAX_LINES ? `\n\n…and ${total - MAX_LINES} more.` : '');

async function connect(token: string, message: Message): Promise<TelegramReply> {
  const { users, pushDevices } = await collections();
  const key = chatKey(message.chat.id);
  const userId = await consumeToken(token, 'telegram_link');
  const user = userId && (await users.findOne({ _id: userId }, { projection: { name: 1 } }));
  if (!user) {
    // Telegram repeats a message it got no answer to, and the link only works once
    if (await pushDevices.findOne({ key })) return { html: `This chat is already connected.\n\n${HELP}` };
    return { ...NOT_CONNECTED, html: 'That link has expired or was already used. Get a new one in Hackcrew under <b>Profile → Notifications</b>.' };
  }
  const label = message.from?.username ? `Telegram (@${message.from.username})` : 'Telegram';
  await pushDevices.updateOne(
    { key },
    { $set: { userId: user._id, kind: 'telegram', label }, $setOnInsert: { _id: new ObjectId(), key, createdAt: new Date() } },
    { upsert: true }
  );
  // One chat per account: connecting a new one replaces the old
  await pushDevices.deleteMany({ userId: user._id, kind: 'telegram', key: { $ne: key } });
  return {
    html: `Connected to <b>${clip(user.name)}</b>'s Hackcrew account. Deadlines, invitations, friend requests and cards assigned to you will arrive here.\n\n${HELP}`,
  };
}

async function deadlines(userId: ObjectId, now: number): Promise<TelegramReply> {
  const button = { label: 'Open hackathons', path: '/dashboard' };
  const all = await deadlinesOf(userId, now);
  if (all.length === 0) return { html: 'No deadlines waiting. Enjoy the calm.', button };
  const lines = all
    .slice(0, MAX_LINES)
    .map((h) => `<b>${clip(h.title)}</b>: ${relative(h.deadline, now)}\n${when(h.deadline)}, ${openTasksText(h.open)}`);
  return { html: lines.join('\n\n') + more(all.length), button };
}

async function tasks(userId: ObjectId, now: number): Promise<TelegramReply> {
  const button = { label: 'Open my tasks', path: '/tasks' };
  const open = await openTasksOf(userId);
  if (open.length === 0) return { html: 'Nothing is assigned to you right now.', button };
  const lines = open
    .slice(0, MAX_LINES)
    .map((t) => `<b>${clip(t.title)}</b>\n${clip(t.source)}${t.dueDate ? `, ${relative(t.dueDate, now)}` : ''}`);
  return { html: lines.join('\n\n') + more(open.length), button };
}

async function answer(message: Message): Promise<TelegramReply | null> {
  // Only one-to-one chats: in a group, one person's deadlines and tasks would be shown to everyone
  if (message.chat.type !== 'private') {
    return message.text?.startsWith('/start') ? { html: 'This bot only works in a private chat with you, not in groups.' } : null;
  }
  const { allowed } = await hit(CHAT_LIMIT, String(message.chat.id));
  if (!allowed) return null;

  // "/tasks@HackcrewBot extra" -> "/tasks", "extra"
  const [word = '', argument] = (message.text ?? '').trim().split(/\s+/);
  const command = word.split('@')[0].toLowerCase();
  if (command === '/start' && argument) return connect(argument, message);

  const { users, pushDevices } = await collections();
  const key = chatKey(message.chat.id);
  const device = await pushDevices.findOne({ key });
  if (!device) return NOT_CONNECTED;
  // Demo accounts delete themselves after a day; their chat goes with them
  if (!(await users.findOne({ _id: device.userId }, { projection: { _id: 1 } }))) {
    await pushDevices.deleteOne({ key });
    return NOT_CONNECTED;
  }
  switch (command) {
    case '/deadlines':
      return deadlines(device.userId, Date.now());
    case '/tasks':
      return tasks(device.userId, Date.now());
    case '/stop':
      await pushDevices.deleteOne({ key });
      return { html: 'Disconnected. You will get no more messages here. Connect again any time from <b>Profile → Notifications</b> in Hackcrew.' };
    case '/start':
    case '/help':
      return { html: HELP };
    default:
      return { html: `I only know these commands:\n\n${HELP}` };
  }
}

/** Handles one update from Telegram; returns the sendMessage fields to answer with, or null for no answer */
export async function handleUpdate(body: unknown) {
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success || !parsed.data.message) return null;
  const reply = await answer(parsed.data.message);
  return reply && messageFields(parsed.data.message.chat.id, reply);
}

/**
 * Development only: Telegram cannot reach localhost, so ask it for new messages instead. Stops by itself when
 * the bot already delivers to a live site, so running locally with the live token never takes it over
 */
export async function startTelegramPolling() {
  if (!env.telegramBotToken || env.appUrl.startsWith('https://')) return;
  console.log('Telegram bot: listening for messages (development).');
  let offset = 0;
  for (;;) {
    try {
      const updates = await telegram<{ update_id: number }[]>('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] }, 35_000);
      for (const update of updates) {
        offset = update.update_id + 1;
        const reply = await handleUpdate(update).catch((err) => {
          console.error('Telegram bot:', err instanceof Error ? err.message : err);
          return null;
        });
        if (reply) await telegram('sendMessage', reply);
      }
    } catch (err) {
      if (err instanceof TelegramError && err.code === 409 && /webhook/i.test(err.message)) {
        console.log('Telegram bot: messages go to the live site, so this server is not listening for them.');
        return;
      }
      if (err instanceof TelegramError && (err.code === 401 || err.code === 404)) {
        console.error('Telegram bot: TELEGRAM_BOT_TOKEN was refused. Copy it again from @BotFather.');
        return;
      }
      console.error('Telegram bot:', err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
