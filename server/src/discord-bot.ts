/*
 * What the Discord bot answers. A channel is connected to a hackathon, and a person to their account, with one-time
 * codes made in Hackcrew. Answers are only shown to the person who sent the command.
 */
import { z } from 'zod';
import { MongoServerError, type ObjectId } from 'mongodb';
import { collections } from './db.js';
import { channelProblem, discord, DiscordError, messageFields, moment, plain, privately, sendToChannel } from './discord.js';
import { hit } from './rate-limit.js';
import { takeToken } from './tokens.js';
import { deadlinesOf, MAX_LINES, openTasksOf, openTasksText, relative } from './whats-next.js';

const LIMIT = { name: 'discord-user', max: 30, windowMs: 60 * 1000 };
// Discord gives up after 3 seconds; before that, ask it for more time (a cold server and database can need it)
const ASK_FOR_TIME_MS = 1500;

const person = z.object({ id: z.string().regex(/^\d{1,20}$/), username: z.string() });
const interactionSchema = z.object({
  id: z.string().regex(/^\d{1,20}$/),
  application_id: z.string().regex(/^\d{1,20}$/),
  type: z.number(),
  token: z.string(),
  guild_id: z.string().optional(),
  channel: z.object({ id: z.string().regex(/^\d{1,20}$/), name: z.string().nullish() }).optional(),
  member: z.object({ user: person }).optional(),
  user: person.optional(),
  data: z.object({ name: z.string(), options: z.array(z.object({ name: z.string(), value: z.unknown() })).optional() }).optional(),
});
type Interaction = z.infer<typeof interactionSchema>;
type Reply = ReturnType<typeof messageFields>;

const EXPIRED = messageFields('That code has expired or was already used. Get a new one in Hackcrew.');
const NOT_LINKED = messageFields('Your Discord is not linked to a Hackcrew account yet. In Hackcrew, open **Profile → Notifications**, choose **Link Discord**, then send the code here with `/link`.', {
  label: 'Open Hackcrew',
  path: '/profile?section=notifications',
});

async function connect(code: string, from: Interaction): Promise<Reply> {
  if (!from.guild_id || !from.channel) return messageFields('Use `/connect` in the server channel that should get the updates.');
  const token = await takeToken(code, 'discord_channel');
  const { hackathons } = await collections();
  // Still the team lead's, since the code was made
  const filter = token?.hackathonId && { _id: token.hackathonId, ownerId: token.userId };
  const doc = filter && (await hackathons.findOne(filter));
  if (!doc) return EXPIRED;
  try {
    await sendToChannel(
      from.channel.id,
      messageFields(`This channel now gets updates for **${plain(doc.title)}**: deadline reminders, finished tasks and new teammates.`, {
        label: 'Open in Hackcrew',
        path: `/dashboard/hackathons/${doc._id.toHexString()}`,
      })
    );
  } catch (err) {
    if (!channelProblem(err)) throw err;
    return messageFields('I cannot post in this channel. Allow the Hackcrew bot to **View Channel** and **Send Messages** here, then get a new code in Hackcrew and try again.');
  }
  await hackathons.updateOne(filter, {
    $set: { discord: { channelId: from.channel.id, channelName: (from.channel.name ?? 'channel').slice(0, 100), connectedAt: new Date() } },
  });
  return messageFields('Connected. You can disconnect it on the hackathon’s page in Hackcrew.');
}

async function link(code: string, who: z.infer<typeof person>): Promise<Reply> {
  const token = await takeToken(code, 'discord_link');
  if (!token) return EXPIRED;
  const { users } = await collections();
  // A Discord account belongs to one Hackcrew account: linking it again moves it
  await users.updateMany({ 'discord.id': who.id, _id: { $ne: token.userId } }, { $unset: { discord: '' } });
  try {
    const linked = await users.findOneAndUpdate({ _id: token.userId }, { $set: { discord: { id: who.id, name: who.username.slice(0, 100) } } });
    if (!linked) return EXPIRED;
    return messageFields(`Linked to **${plain(linked.name)}**'s Hackcrew account. Try \`/deadlines\` or \`/tasks\`: only you see the answers.`);
  } catch (err) {
    // Two codes used at the same moment
    if (err instanceof MongoServerError && err.code === 11000) return EXPIRED;
    throw err;
  }
}

const more = (total: number) => (total > MAX_LINES ? `\n\n…and ${total - MAX_LINES} more.` : '');

async function deadlines(userId: ObjectId, now: number): Promise<Reply> {
  const button = { label: 'Open hackathons', path: '/dashboard' };
  const all = await deadlinesOf(userId, now);
  if (!all.length) return messageFields('No deadlines waiting. Enjoy the calm.', button);
  const lines = all.slice(0, MAX_LINES).map((h) => `**${plain(h.title)}**: ${relative(h.deadline, now)}\n${moment(h.deadline)}, ${openTasksText(h.open)}`);
  return messageFields(lines.join('\n\n') + more(all.length), button);
}

async function tasks(userId: ObjectId, now: number): Promise<Reply> {
  const button = { label: 'Open my tasks', path: '/tasks' };
  const open = await openTasksOf(userId);
  if (!open.length) return messageFields('Nothing is assigned to you right now.', button);
  const lines = open.slice(0, MAX_LINES).map((t) => `**${plain(t.title, 70)}**\n${plain(t.source, 60)}${t.dueDate ? `, ${relative(t.dueDate, now)}` : ''}`);
  return messageFields(lines.join('\n\n') + more(open.length), button);
}

async function answer(from: Interaction): Promise<Reply> {
  const who = from.member?.user ?? from.user;
  if (!who || !from.data) return messageFields('I did not understand that.');
  if (!(await hit(LIMIT, who.id)).allowed) return messageFields('That was a lot of commands. Try again in a minute.');
  const code = String(from.data.options?.find((o) => o.name === 'code')?.value ?? '').trim();
  if (from.data.name === 'connect') return connect(code, from);
  if (from.data.name === 'link') return link(code, who);

  const { users } = await collections();
  const user = await users.findOne({ 'discord.id': who.id }, { projection: { _id: 1 } });
  if (!user) return NOT_LINKED;
  switch (from.data.name) {
    case 'deadlines':
      return deadlines(user._id, Date.now());
    case 'tasks':
      return tasks(user._id, Date.now());
    case 'unlink':
      await users.updateOne({ _id: user._id }, { $unset: { discord: '' } });
      return messageFields('Unlinked. Link it again any time from **Profile → Notifications** in Hackcrew.');
    default:
      return messageFields('I do not know that command. Try `/deadlines` or `/tasks`.');
  }
}

/** Handles one command from Discord; returns what to answer the request with, or null when it was already answered */
export async function handleInteraction(body: unknown): Promise<object | null> {
  const parsed = interactionSchema.safeParse(body);
  // Discord's check that this address is alive carries hardly any fields
  if ((body as { type?: number } | null)?.type === 1) return { type: 1 };
  if (!parsed.success) return { type: 4, data: privately(messageFields('I did not understand that.')) };
  const from = parsed.data;
  const work = answer(from).catch((err) => {
    console.error('Discord bot:', err instanceof Error ? err.message : err);
    return messageFields('Something went wrong in Hackcrew. Try again in a moment.');
  });

  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), ASK_FOR_TIME_MS)));
  const quick = await Promise.race([work, late]);
  clearTimeout(timer);
  if (quick) return { type: 4, data: privately(quick) };

  try {
    await discord('POST', `/interactions/${from.id}/${from.token}/callback`, { type: 5, data: { flags: privately(messageFields('')).flags & 64 } });
  } catch (err) {
    console.error('Discord bot:', err instanceof DiscordError ? err.message : 'no answer');
    return { type: 4, data: privately(await work) };
  }
  await discord('PATCH', `/webhooks/${from.application_id}/${from.token}/messages/@original`, await work).catch((err) =>
    console.error('Discord bot:', err instanceof Error ? err.message : err)
  );
  return null;
}
