/*
 * What the Discord bot answers. A channel is connected to a hackathon or project, and a person to their account, with
 * one-time codes made in Hackcrew. Answers are only shown to the person who sent the command. What the task commands
 * and buttons do is in discord-tasks.ts.
 */
import { z } from 'zod';
import { MongoServerError, type ObjectId } from 'mongodb';
import { collections } from './db.js';
import { boardPath, channelProblem, discord, DiscordError, messageFields, moment, personKey, plain, privately, sendToChannel } from './discord.js';
import { add, pressed, status, suggestBoards, tasks } from './discord-tasks.js';
import { hit } from './rate-limit.js';
import { takeToken } from './tokens.js';
import { deadlinesOf, MAX_LINES, openTasksText, relative } from './whats-next.js';

const LIMIT = { name: 'discord-user', max: 30, windowMs: 60 * 1000 };
const SUGGEST_LIMIT = { name: 'discord-suggest', max: 120, windowMs: 60 * 1000 };
// Discord's numbers for what arrived
const PING = 1;
const BUTTON = 3;
const SUGGEST = 4;
// Discord gives up after 3 seconds; before that, ask it for more time (a cold server and database can need it)
const ASK_FOR_TIME_MS = 1500;

const person = z.object({ id: z.string().regex(/^\d{1,20}$/), username: z.string() });
const interactionSchema = z.object({
  id: z.string().regex(/^\d{1,20}$/),
  application_id: z.string().regex(/^\d{1,20}$/),
  type: z.number(),
  token: z.string(),
  guild_id: z.string().optional(),
  channel: z.object({ id: z.string().regex(/^\d{1,20}$/), name: z.string().nullish(), parent_id: z.string().nullish() }).optional(),
  member: z.object({ user: person }).optional(),
  user: person.optional(),
  data: z
    .object({
      name: z.string().optional(),
      // The button that was pressed
      custom_id: z.string().optional(),
      options: z.array(z.object({ name: z.string(), value: z.unknown(), focused: z.boolean().optional() })).optional(),
    })
    .optional(),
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
  if (!token) return EXPIRED;
  const { hackathons, projects } = await collections();
  const kind = token.projectId ? 'project' : 'hackathon';
  // Still the lead's, since the code was made
  const filter = { _id: (token.projectId ?? token.hackathonId)!, ownerId: token.userId };
  const doc = await (kind === 'project' ? projects.findOne(filter) : hackathons.findOne(filter));
  if (!doc) return EXPIRED;
  const updates = kind === 'project' ? 'finished cards and new teammates' : 'deadline reminders, finished tasks and new teammates';
  try {
    await sendToChannel(
      from.channel.id,
      messageFields(
        `This channel now gets updates for **${plain(doc.title)}**: ${updates}.\nTeammates who link their Hackcrew account can use \`/add\`, \`/tasks\` and \`/status\` here.`,
        { label: 'Open in Hackcrew', path: boardPath(kind, doc._id) }
      )
    );
  } catch (err) {
    if (!channelProblem(err)) throw err;
    return messageFields('I cannot post in this channel. Allow the Hackcrew bot to **View Channel** and **Send Messages** here, then get a new code in Hackcrew and try again.');
  }
  const set = { $set: { discord: { channelId: from.channel.id, channelName: (from.channel.name ?? 'channel').slice(0, 100), connectedAt: new Date() } } };
  await (kind === 'project' ? projects.updateOne(filter, set) : hackathons.updateOne(filter, set));
  return messageFields(`Connected. You can disconnect it on the ${kind}’s page in Hackcrew.`);
}

async function link(code: string, who: z.infer<typeof person>): Promise<Reply> {
  const token = await takeToken(code, 'discord_link');
  if (!token) return EXPIRED;
  const { users, pushDevices } = await collections();
  // A Discord account belongs to one Hackcrew account: linking it again moves it
  await users.updateMany({ 'discord.id': who.id, _id: { $ne: token.userId } }, { $unset: { discord: '' } });
  try {
    const linked = await users.findOneAndUpdate({ _id: token.userId }, { $set: { discord: { id: who.id, name: who.username.slice(0, 100) } } });
    if (!linked) return EXPIRED;
    // Private messages stop for the account it was linked to, and for the Discord this account had before
    const key = personKey(who.id);
    await pushDevices.deleteMany({ kind: 'discord', $or: [{ key, userId: { $ne: token.userId } }, { userId: token.userId, key: { $ne: key } }] });
    return messageFields(`Linked to **${plain(linked.name)}**'s Hackcrew account. Try \`/tasks\`, \`/add\` or \`/status\`: only you see the answers. To get your notifications here as private messages, turn them on under **Profile → Notifications** in Hackcrew.`);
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

async function answer(from: Interaction): Promise<Reply> {
  const who = from.member?.user ?? from.user;
  if (!who || !from.data) return messageFields('I did not understand that.');
  if (!(await hit(LIMIT, who.id)).allowed) return messageFields('That was a lot of commands. Try again in a minute.');
  const option = (name: string) => String(from.data?.options?.find((o) => o.name === name)?.value ?? '').trim();
  const code = option('code');
  if (from.data.name === 'connect') return connect(code, from);
  if (from.data.name === 'link') return link(code, who);

  const { users, pushDevices } = await collections();
  const user = await users.findOne({ 'discord.id': who.id }, { projection: { _id: 1 } });
  if (!user) return NOT_LINKED;
  const { channel } = from;
  if (from.type === BUTTON) return (await pressed(from.data.custom_id ?? '', user._id, channel, Date.now())) ?? messageFields('That button no longer works. Try `/tasks`.');
  switch (from.data.name) {
    case 'deadlines':
      return deadlines(user._id, Date.now());
    case 'tasks':
      return tasks(user._id, channel, Date.now());
    case 'add':
      return add(user._id, option('title'), option('in'), channel);
    case 'status':
      return status(user._id, option('in'), channel, Date.now());
    case 'unlink':
      await users.updateOne({ _id: user._id }, { $unset: { discord: '' } });
      await pushDevices.deleteMany({ userId: user._id, kind: 'discord' });
      return messageFields('Unlinked. Link it again any time from **Profile → Notifications** in Hackcrew.');
    default:
      return messageFields('I do not know that command. Try `/tasks`, `/add`, `/status` or `/deadlines`.');
  }
}

const refused = (content: string) => ({ type: 4, data: privately(messageFields(content)) });

/** Suggestions for the "in" option while someone types. There is no asking for more time here: late ones are not shown */
async function suggest(from: Interaction) {
  const none = { type: 8, data: { choices: [] as { name: string; value: string }[] } };
  const who = from.member?.user ?? from.user;
  const typed = from.data?.options?.find((o) => o.focused);
  if (!who || typed?.name !== 'in' || !(await hit(SUGGEST_LIMIT, who.id)).allowed) return none;
  const { users } = await collections();
  const user = await users.findOne({ 'discord.id': who.id }, { projection: { _id: 1 } });
  return user ? { type: 8, data: { choices: await suggestBoards(user._id, String(typed.value ?? '')) } } : none;
}

/** Handles one command or button from Discord; returns what to answer the request with, or null when it was already answered */
export async function handleInteraction(body: unknown): Promise<object | null> {
  const parsed = interactionSchema.safeParse(body);
  // Discord's check that this address is alive carries hardly any fields
  if ((body as { type?: number } | null)?.type === PING) return { type: 1 };
  if (!parsed.success) return refused('I did not understand that.');
  const from = parsed.data;
  if (from.type === SUGGEST) {
    return suggest(from).catch((err) => {
      console.error('Discord bot:', err instanceof Error ? err.message : err);
      return { type: 8, data: { choices: [] } };
    });
  }
  // A button changes the message it is on; a command gets a new one. Buttons that are left out must be named as gone
  const button = from.type === BUTTON;
  const fields = (reply: Reply) => (button ? { components: [], ...reply } : reply);
  const now = (reply: Reply) => ({ type: button ? 7 : 4, data: privately(fields(reply)) });
  const work = answer(from).catch((err) => {
    console.error('Discord bot:', err instanceof Error ? err.message : err);
    return messageFields('Something went wrong in Hackcrew. Try again in a moment.');
  });

  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), ASK_FOR_TIME_MS)));
  const quick = await Promise.race([work, late]);
  clearTimeout(timer);
  if (quick) return now(quick);

  try {
    const wait = button ? { type: 6 } : { type: 5, data: { flags: privately(messageFields('')).flags & 64 } };
    await discord('POST', `/interactions/${from.id}/${from.token}/callback`, wait);
  } catch (err) {
    console.error('Discord bot:', err instanceof DiscordError ? err.message : 'no answer');
    return now(await work);
  }
  await discord('PATCH', `/webhooks/${from.application_id}/${from.token}/messages/@original`, fields(await work)).catch((err) =>
    console.error('Discord bot:', err instanceof Error ? err.message : err)
  );
  return null;
}
