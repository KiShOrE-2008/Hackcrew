import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { collections } from '../db.js';
import { currentUserId, requireUser } from '../auth-middleware.js';
import { env } from '../env.js';
import { deviceLabel, isAllowedEndpoint, notifyUser, pushReady, PUSH_TOPICS, topicOn, type PushDeviceDoc } from '../push.js';

export const pushRouter = Router();
pushRouter.use(requireUser('Not signed in'));

// A person can have notifications on a handful of browsers and phones; old ones are replaced first
const MAX_DEVICES = 10;

const deviceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('web'),
    subscription: z.object({
      endpoint: z.string().max(2000).refine(isAllowedEndpoint, 'That is not a browser push service address.'),
      keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
    }),
  }),
  z.object({ kind: z.literal('fcm'), token: z.string().min(20).max(4096), appVersion: z.string().regex(/^\d+(\.\d+){0,3}$/).optional() }),
]);

const prefsSchema = z
  .object(Object.fromEntries(PUSH_TOPICS.map((t) => [t, z.boolean().optional()])) as Record<(typeof PUSH_TOPICS)[number], z.ZodOptional<z.ZodBoolean>>)
  .strict();

const prefsOf = (prefs: Partial<Record<string, boolean>> | undefined) =>
  Object.fromEntries(PUSH_TOPICS.map((t) => [t, topicOn(prefs, t)]));

// What the page needs to offer notifications: the browser key, and whether the app and Telegram can get them
pushRouter.get('/config', (_req, res) => {
  const ready = pushReady();
  res.json({ webPublicKey: ready.web ? env.vapidPublicKey : null, app: ready.fcm, telegram: ready.telegram });
});

// This person's devices and topics, for the settings
pushRouter.get('/', async (_req, res) => {
  const userId = currentUserId(res);
  const { users, pushDevices } = await collections();
  const [user, devices] = await Promise.all([
    users.findOne({ _id: userId }, { projection: { notificationPrefs: 1 } }),
    pushDevices.find({ userId }).sort({ createdAt: -1 }).toArray(),
  ]);
  res.json({
    prefs: prefsOf(user?.notificationPrefs),
    devices: devices.map((d) => ({ id: d._id.toHexString(), kind: d.kind, key: d.key, label: d.label, createdAt: d.createdAt })),
  });
});

// Turn notifications on for this browser or phone
pushRouter.post('/devices', async (req, res) => {
  const parsed = deviceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const ready = pushReady();
  if (!(parsed.data.kind === 'web' ? ready.web : ready.fcm)) {
    res.status(503).json({ error: 'Notifications are not set up on this server yet.' });
    return;
  }
  const userId = currentUserId(res);
  const { pushDevices } = await collections();
  const key = parsed.data.kind === 'web' ? parsed.data.subscription.endpoint : parsed.data.token;
  const label = parsed.data.kind === 'fcm' ? 'Hackcrew app on Android' : deviceLabel(req.get('user-agent'));
  // The same browser signing in to another account moves over to it
  await pushDevices.updateOne(
    { key },
    {
      $set: {
        userId,
        kind: parsed.data.kind,
        label,
        ...(parsed.data.kind === 'web' ? { keys: parsed.data.subscription.keys } : {}),
        ...(parsed.data.kind === 'fcm' && parsed.data.appVersion ? { appVersion: parsed.data.appVersion } : {}),
      },
      $setOnInsert: { _id: new ObjectId(), key, createdAt: new Date() },
    },
    { upsert: true }
  );
  const extra = await pushDevices.find({ userId }, { projection: { _id: 1 } }).sort({ createdAt: -1 }).skip(MAX_DEVICES).toArray();
  if (extra.length) await pushDevices.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
  res.status(201).json({ ok: true });
});

// Turn them off for one device: this one (by key), or another from the list (by id)
pushRouter.delete('/devices', async (req, res) => {
  const parsed = z.object({ key: z.string().max(4096).optional(), id: z.string().optional() }).safeParse(req.body ?? {});
  const userId = currentUserId(res);
  const { pushDevices } = await collections();
  if (parsed.success && parsed.data.key) await pushDevices.deleteOne({ userId, key: parsed.data.key });
  else if (parsed.success && parsed.data.id && ObjectId.isValid(parsed.data.id))
    await pushDevices.deleteOne({ userId, _id: new ObjectId(parsed.data.id) });
  else {
    res.status(400).json({ error: 'Say which device.' });
    return;
  }
  res.json({ ok: true });
});

// Switch topics on or off
pushRouter.patch('/prefs', async (req, res) => {
  const parsed = prefsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const userId = currentUserId(res);
  const { users } = await collections();
  const set = Object.fromEntries(Object.entries(parsed.data).map(([k, v]) => [`notificationPrefs.${k}`, v]));
  const user = await users.findOneAndUpdate({ _id: userId }, { $set: set }, { returnDocument: 'after', projection: { notificationPrefs: 1 } });
  res.json({ prefs: prefsOf(user?.notificationPrefs) });
});

// A test notification to all of this person's devices, so they can see it works; sent whatever the topics say
pushRouter.post('/test', async (_req, res) => {
  const userId = currentUserId(res);
  const { pushDevices } = await collections();
  const devices = await pushDevices.countDocuments({ userId });
  const sent = await notifyUser(
    userId,
    {
      topic: 'deadlines',
      title: 'Notifications are on',
      body: 'This is how Hackcrew will tell you about deadlines, invitations and friend requests.',
      url: '/profile?section=notifications',
      tag: 'test',
    },
    { ignorePrefs: true }
  );
  res.json({ devices, sent });
});
