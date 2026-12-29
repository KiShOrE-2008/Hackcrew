/*
 * Notifications on people's devices, even when Hackcrew is closed: Web Push for browsers (and the installed web
 * app), Firebase Cloud Messaging for the Android app, which cannot receive Web Push, a connected Telegram chat, and
 * private messages from the Discord bot.
 *
 * Each browser, phone or chat that turned notifications on is one device document. notify() sends to all of a
 * person's devices for the topics they have left on, and forgets devices the push service says are gone.
 * It never throws and gives up on slow services, so the action that triggered it still answers quickly.
 */
import { sendNotification } from 'web-push';
import { ObjectId } from 'mongodb';
import { collections } from './db.js';
import { discordReady, sendPrivately } from './discord.js';
import { env } from './env.js';
import { googleAccessToken } from './firebase.js';
import { sendTelegram } from './telegram.js';

export type PushTopic = 'friends' | 'invites' | 'tasks' | 'deadlines' | 'activity' | 'chat';
export const PUSH_TOPICS: PushTopic[] = ['friends', 'invites', 'tasks', 'deadlines', 'activity', 'chat'];
// Topics that stay off until switched on (the rest are on unless switched off)
export const OPT_IN_TOPICS = new Set<PushTopic>(['activity']);

/** Whether a person gets a topic, from their stored choices */
export const topicOn = (prefs: Partial<Record<string, boolean>> | undefined, topic: PushTopic) =>
  OPT_IN_TOPICS.has(topic) ? prefs?.[topic] === true : prefs?.[topic] !== false;

export interface PushMessage {
  // 'app' is news about the Android app itself, which has no switch of its own
  topic: PushTopic | 'app';
  title: string;
  body: string;
  // The page that opens when the notification is tapped
  url: string;
  // Notifications with the same tag replace each other instead of piling up
  tag?: string;
}

export interface PushDeviceDoc {
  _id: ObjectId;
  userId: ObjectId;
  kind: 'web' | 'fcm' | 'telegram' | 'discord';
  // The browser's push endpoint, the app's FCM token, "telegram:<chat id>" or "discord:<person's id>"; unique
  key: string;
  // Web push only: the browser's encryption keys
  keys?: { p256dh: string; auth: string };
  // Discord only: the private chat between the bot and the person
  chatId?: string;
  // "Chrome on Android", for the list of devices in settings
  label: string;
  // Android app only: its version; missing until the app is opened once after versions began to be recorded
  appVersion?: string;
  // The published version this phone was last told about, so nobody is told twice
  updateNotifiedFor?: string;
  createdAt: Date;
  lastSentAt?: Date;
}

export const pushReady = () => ({
  web: Boolean(env.vapidPublicKey && env.vapidPrivateKey),
  fcm: Boolean(env.firebaseServiceAccount),
  telegram: Boolean(env.telegramBotToken),
  discord: discordReady(),
});

const SEND_TIMEOUT_MS = 5000;

// Browsers' push services. The server posts to whatever endpoint a browser hands it, so only these are accepted
const PUSH_HOSTS = [/\.googleapis\.com$/, /\.mozilla\.com$/, /\.mozaws\.net$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];

export function isAllowedEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    if (env.allowAnyPushEndpoint) return url.protocol === 'https:' || url.protocol === 'http:';
    return url.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(url.hostname));
  } catch {
    return false;
  }
}

/** "Chrome on Android" from a User-Agent header */
export function deviceLabel(userAgent = '') {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /SamsungBrowser/.test(userAgent)
      ? 'Samsung Internet'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Browser';
  const system = /Android/.test(userAgent)
    ? 'Android'
    : /iPhone|iPad/.test(userAgent)
      ? 'iPhone'
      : /Mac OS X/.test(userAgent)
        ? 'Mac'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : '';
  return system ? `${browser} on ${system}` : browser;
}

// --- Web Push -------------------------------------------------------------------------------------------------

function vapidSubject() {
  if (env.vapidSubject) return env.vapidSubject;
  return env.appUrl.startsWith('https://') ? env.appUrl : 'mailto:notifications@hackcrew.invalid';
}

/** Sends to one browser; 'gone' when the push service says the subscription no longer exists */
async function sendWeb(device: PushDeviceDoc, message: PushMessage): Promise<'sent' | 'gone' | 'failed'> {
  if (!device.keys) return 'gone';
  try {
    await sendNotification({ endpoint: device.key, keys: device.keys }, JSON.stringify(message), {
      vapidDetails: { subject: vapidSubject(), publicKey: env.vapidPublicKey!, privateKey: env.vapidPrivateKey! },
      TTL: 24 * 60 * 60,
      urgency: message.topic === 'deadlines' ? 'high' : 'normal',
      timeout: SEND_TIMEOUT_MS,
      ...(message.tag ? { topic: message.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
    });
    return 'sent';
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return 'gone';
    console.error('Web push failed:', status ?? (err instanceof Error ? err.message : err));
    return 'failed';
  }
}

// --- Firebase Cloud Messaging ----------------------------------------------------------------------------------

async function sendFcm(device: PushDeviceDoc, message: PushMessage): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const res = await fetch(`${env.fcmApiUrl}/v1/projects/${env.firebaseServiceAccount!.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await googleAccessToken('https://www.googleapis.com/auth/firebase.messaging')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: device.key,
          notification: { title: message.title, body: message.body },
          data: { url: message.url, topic: message.topic },
          android: {
            priority: message.topic === 'deadlines' ? 'high' : 'normal',
            notification: { tag: message.tag, icon: 'ic_stat_hackcrew', color: '#2b44c9', channel_id: 'hackcrew' },
          },
        },
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (res.ok) return 'sent';
    const text = await res.text();
    // The app was uninstalled or its token replaced
    if (res.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text)) return 'gone';
    console.error(`FCM answered ${res.status}: ${text.slice(0, 200)}`);
    return 'failed';
  } catch (err) {
    console.error('FCM failed:', err instanceof Error ? err.message : err);
    return 'failed';
  }
}

// --- Sending ---------------------------------------------------------------------------------------------------

/** Sends to these devices, forgets those that are gone, and returns the ids of those it reached */
async function deliver(devices: PushDeviceDoc[], message: PushMessage): Promise<ObjectId[]> {
  const { pushDevices } = await collections();
  const results = await Promise.all(
    devices.map((d) => {
      if (d.kind === 'web') return sendWeb(d, message);
      if (d.kind === 'fcm') return sendFcm(d, message);
      return d.kind === 'telegram' ? sendTelegram(d.key, message) : sendPrivately(d.chatId!, message);
    })
  );
  const gone = devices.filter((_, i) => results[i] === 'gone').map((d) => d._id);
  const sent = devices.filter((_, i) => results[i] === 'sent').map((d) => d._id);
  await Promise.all([
    gone.length ? pushDevices.deleteMany({ _id: { $in: gone } }) : null,
    sent.length ? pushDevices.updateMany({ _id: { $in: sent } }, { $set: { lastSentAt: new Date() } }) : null,
  ]);
  return sent;
}

/**
 * Sends a notification to everyone listed, on every device they turned notifications on, unless they switched
 * that topic off. Returns how many devices it reached. Never throws
 */
export async function notify(userIds: ObjectId[], message: PushMessage, options: { ignorePrefs?: boolean } = {}): Promise<number> {
  const ready = pushReady();
  const kinds = (['web', 'fcm', 'telegram', 'discord'] as const).filter((k) => ready[k]);
  if (userIds.length === 0 || kinds.length === 0) return 0;
  try {
    const { users, pushDevices } = await collections();
    const wanted = await users
      .find(
        {
          _id: { $in: userIds },
          ...(options.ignorePrefs
            ? {}
            : { [`notificationPrefs.${message.topic}`]: OPT_IN_TOPICS.has(message.topic as PushTopic) ? true : { $ne: false } }),
        },
        { projection: { _id: 1 } }
      )
      .toArray();
    if (wanted.length === 0) return 0;
    const devices = await pushDevices
      .find({ userId: { $in: wanted.map((u) => u._id) }, kind: { $in: kinds } })
      .toArray();
    return (await deliver(devices, message)).length;
  } catch (err) {
    console.error('Could not send notifications:', err instanceof Error ? err.message : err);
    return 0;
  }
}

// Phones whose app is not the published version. One that never said its version is most likely an old one
const oldApps = (version: string) => ({ kind: 'fcm' as const, appVersion: { $ne: version } });

/** How many phones with an older app are still to be told about this version, and how many were */
export async function oldAppCounts(version: string) {
  const { pushDevices } = await collections();
  const [waiting, notified] = await Promise.all([
    pushDevices.countDocuments({ ...oldApps(version), updateNotifiedFor: { $ne: version } }),
    pushDevices.countDocuments({ kind: 'fcm', updateNotifiedFor: version }),
  ]);
  return { waiting, notified };
}

// Small batches, few enough for one request on Vercel; the admin page says when some are left
const BATCH = 50;
const BATCHES = 4;

/** Tells phones with an older app, once per version, that a new one is ready. The app then shows its own steps */
export async function notifyOldApps(version: string): Promise<number> {
  const { pushDevices } = await collections();
  const devices = await pushDevices
    .find({ ...oldApps(version), updateNotifiedFor: { $ne: version } })
    .limit(BATCH * BATCHES)
    .toArray();
  let total = 0;
  for (let i = 0; i < devices.length; i += BATCH) {
    const sent = await deliver(devices.slice(i, i + BATCH), {
      topic: 'app',
      title: 'Update your Hackcrew app',
      body: `Version ${version} is ready. Tap to see how to install it.`,
      url: '/dashboard?update=app',
      tag: 'app-update',
    });
    if (sent.length) await pushDevices.updateMany({ _id: { $in: sent } }, { $set: { updateNotifiedFor: version } });
    total += sent.length;
  }
  return total;
}

/** notify() for one person, by id */
export const notifyUser = (userId: ObjectId, message: PushMessage, options?: { ignorePrefs?: boolean }) =>
  notify([userId], message, options);

/** A person's name for notification text */
export async function nameOf(userId: ObjectId) {
  const { users } = await collections();
  return (await users.findOne({ _id: userId }, { projection: { name: 1 } }))?.name ?? 'Someone';
}
