/*
 * Notifications on this device. In a browser (and the installed web app) that is Web Push through the service
 * worker; inside the Android app it is Firebase Cloud Messaging, handled in native.ts.
 *
 * Turning them on links this device to the signed-in account on the server. Signing out unlinks it, so a shared
 * computer never shows the previous person's notifications; signing back in as the same person links it again.
 */
import { api } from './api';
import { isInstalled, isIos, isNativeApp } from './pwa';

export type PushState =
  | 'on'
  | 'off'
  // The person said no in the browser; only they can undo it, in the site settings
  | 'blocked'
  // The browser cannot receive push at all
  | 'unsupported'
  // iPhone and iPad: only the web app added to the Home Screen can
  | 'needs-install'
  // The server has no keys for this kind of device yet
  | 'not-configured';

// Who turned notifications on in this browser, so signing back in re-links it for them and nobody else
const OWNER_KEY = 'hackcrew-push-owner';

const ownerOf = () => {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
};
const setOwner = (userId: string | null) => {
  try {
    if (userId) localStorage.setItem(OWNER_KEY, userId);
    else localStorage.removeItem(OWNER_KEY);
  } catch {
    // Storage blocked: re-linking after sign-in just will not happen automatically
  }
};

const webPushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** The service worker that shows notifications. In development a push-only one, which caches nothing */
async function registration() {
  if (import.meta.env.PROD) return navigator.serviceWorker.ready;
  return navigator.serviceWorker.register('/sw.js?push-only');
}

const fromBase64Url = (value: string) => {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};

const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  if (!a) return false;
  const bytes = new Uint8Array(a);
  return bytes.length === b.length && bytes.every((v, i) => v === b[i]);
};

async function currentSubscription() {
  if (!webPushSupported()) return null;
  return (await registration()).pushManager.getSubscription();
}

/** Whether this device gets notifications, and if not, why */
export async function pushState(): Promise<PushState> {
  if (isNativeApp()) return (await import('./native')).appPushState();
  if (isIos() && !isInstalled()) return 'needs-install';
  if (!webPushSupported()) return 'unsupported';
  const config = await api.pushConfig();
  if (!config.webPublicKey) return 'not-configured';
  if (Notification.permission === 'denied') return 'blocked';
  return (await currentSubscription()) && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Asks for permission and links this device to the signed-in account. Returns the new state */
export async function enablePush(userId: string): Promise<PushState> {
  if (isNativeApp()) return (await import('./native')).enableAppPush(userId);
  const config = await api.pushConfig();
  if (!config.webPublicKey) return 'not-configured';
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'blocked';
  if (permission !== 'granted') return 'off';
  const reg = await registration();
  const serverKey = fromBase64Url(config.webPublicKey);
  let subscription = await reg.pushManager.getSubscription();
  // A subscription made for another server key cannot be reused
  if (subscription && !sameKey(subscription.options.applicationServerKey, serverKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
  await api.addPushDevice({ kind: 'web', subscription: subscription.toJSON() as PushSubscriptionJSON });
  setOwner(userId);
  return 'on';
}

/** Stops notifications on this device for good (until turned on again) */
export async function disablePush(): Promise<PushState> {
  if (isNativeApp()) return (await import('./native')).disableAppPush();
  const subscription = await currentSubscription();
  if (subscription) {
    await api.removePushDevice({ key: subscription.endpoint }).catch(() => {});
    await subscription.unsubscribe().catch(() => {});
  }
  setOwner(null);
  return 'off';
}

/** On sign-out: this account's notifications stop here, but the browser keeps its permission */
export async function unlinkPushOnSignOut() {
  try {
    if (isNativeApp()) return await (await import('./native')).unlinkAppPush();
    const subscription = await currentSubscription();
    if (subscription) await api.removePushDevice({ key: subscription.endpoint });
  } catch {
    // Signing out goes ahead regardless
  }
}

/**
 * After sign-in: if this person turned notifications on here before, link the device to them again. Browsers
 * also replace subscriptions now and then; this keeps the server's copy current
 */
export async function relinkPush(userId: string) {
  try {
    if (isNativeApp()) return await (await import('./native')).relinkAppPush(userId);
    if (ownerOf() !== userId || !webPushSupported() || Notification.permission !== 'granted') return;
    const subscription = await currentSubscription();
    if (subscription) await api.addPushDevice({ kind: 'web', subscription: subscription.toJSON() as PushSubscriptionJSON });
  } catch {
    // Not important enough to bother anyone about
  }
}

export { ownerOf as pushOwner, setOwner as setPushOwner };
