/*
 * Behaviour that only applies inside the Android app (Capacitor). This file is loaded on demand when the
 * page runs in the app, so the website never downloads it.
 */
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { PushNotifications } from '@capacitor/push-notifications';
import type { createBrowserRouter } from 'react-router';
import { api } from './api';
import { pushOwner, setPushOwner, type PushState } from './push';

type AppRouter = ReturnType<typeof createBrowserRouter>;

const RETURN_PREFIX = 'com.hacktrack.app://auth';
const VERIFIER_KEY = 'hacktrack-google-verifier';
// Which provider the sign-in in the browser is for, so a failure is reported as that provider's
const PROVIDER_KEY = 'hacktrack-signin-provider';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/**
 * Google does not allow its sign-in page inside apps (and GitHub's works better with the browser's saved
 * sign-in), so it opens in the phone's browser. The app keeps a secret and sends only its hash; the browser
 * comes back with a one-time code that works only with the secret
 */
export async function signInInBrowser(provider: 'google' | 'github') {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  localStorage.setItem(VERIFIER_KEY, verifier);
  localStorage.setItem(PROVIDER_KEY, provider);
  await Browser.open({ url: `${window.location.origin}/api/auth/${provider}?app=${challenge}` });
}

async function finishBrowserSignIn(url: string) {
  await Browser.close().catch(() => {});
  const params = new URL(url.replace(RETURN_PREFIX, 'https://app.invalid/auth')).searchParams;
  const verifier = localStorage.getItem(VERIFIER_KEY);
  const failed = `${localStorage.getItem(PROVIDER_KEY) === 'github' ? 'github' : 'google'}_failed`;
  localStorage.removeItem(VERIFIER_KEY);
  localStorage.removeItem(PROVIDER_KEY);
  const token = params.get('token');
  if (!token || !verifier) {
    window.location.href = `/login?error=${encodeURIComponent(params.get('error') ?? failed)}`;
    return;
  }
  try {
    await api.appLogin(token, verifier);
    window.location.href = '/dashboard';
  } catch {
    window.location.href = `/login?error=${failed}`;
  }
}

/** Saves a calendar file from the signed-in session and opens Android's share sheet (Calendar, Drive, …) */
async function shareCalendar(href: string) {
  try {
    const res = await fetch(href, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Calendar export failed (${res.status})`);
    const name = /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'hackcrew.ics';
    const file = await Filesystem.writeFile({
      path: name,
      data: await res.text(),
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({ title: 'Hackcrew deadlines', url: file.uri, dialogTitle: 'Add to your calendar' });
  } catch (err) {
    // Closing the share sheet without choosing also lands here; only report real failures
    if (err instanceof Error && !/cancel/i.test(err.message)) alert(`Could not export the calendar. ${err.message}`);
  }
}

/** A Hackcrew link tapped in another app (WhatsApp, email, Telegram): go to its page */
function openSiteLink(link: string, router: AppRouter) {
  const url = new URL(link);
  if (url.origin !== window.location.origin) return;
  const { location } = router.state;
  const to = url.pathname + url.search + url.hash;
  // Tapping the link of the page already open should not add a second copy for the back button
  router.navigate(to, { replace: to === location.pathname + location.search + location.hash });
}

/** Links to other sites open in the phone's browser; calendar files go to the share sheet */
function handleLinks() {
  document.addEventListener(
    'click',
    (e) => {
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || e.defaultPrevented) return;
      const url = new URL(link.href, window.location.href);
      if (url.protocol === 'mailto:' || url.protocol === 'tel:') return;
      if (url.origin !== window.location.origin) {
        e.preventDefault();
        Browser.open({ url: url.href });
      } else if (url.pathname.endsWith('.ics')) {
        e.preventDefault();
        shareCalendar(url.href);
      }
    },
    true
  );
}

// Where back goes from a page opened directly (from a notification, a link or after a restart)
const PARENTS: [RegExp, string][] = [
  [/^\/dashboard\/hackathons\/[^/]+/, '/dashboard'],
  [/^\/projects\/[^/]+/, '/projects'],
  [/^\/(forgot-password|reset-password)$/, '/login'],
];

/**
 * Android's back button, the way apps work: close an open dialog first; otherwise go back to the page you came
 * from in this visit; with nothing earlier, a detail page goes to its list, and anywhere else a second press
 * leaves the app.
 *
 * The browser's own history is not used to decide: it keeps pages from earlier visits, and going back onto the
 * sign-in page bounced straight to the dashboard, so back never left the app. Instead this keeps the visit's own
 * list of pages, one per history entry, from the router
 */
function handleBackButton(router: AppRouter) {
  const visited = [router.state.location.key];
  let goingBack = false;
  router.subscribe((state) => {
    const { historyAction } = state;
    const key = state.location.key;
    if (key === visited.at(-1)) return;
    if (historyAction === 'PUSH') visited.push(key);
    else if (historyAction === 'REPLACE') visited[visited.length - 1] = key;
    else if (goingBack) {
      visited.pop();
      goingBack = false;
    } else {
      // Moved through history some other way (a swipe or a link with history.back): follow it if we can
      const at = visited.lastIndexOf(key);
      if (at >= 0) visited.length = at + 1;
      else visited.push(key);
    }
  });

  App.addListener('backButton', () => {
    if (document.querySelector('[role="dialog"]')) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      return;
    }
    // Still on its way to a page (a slow connection): wait rather than stacking up presses
    if (router.state.navigation.state !== 'idle' || goingBack) return;
    if (visited.length > 1) {
      // The previous entry in this visit; going back (not forward to a copy) also brings back its scroll position
      goingBack = true;
      window.history.back();
      return;
    }
    const path = router.state.location.pathname;
    const parent = PARENTS.find(([pattern]) => pattern.test(path))?.[1];
    if (parent) router.navigate(parent, { replace: true });
    else confirmExit();
  });
}

// Leaving takes two presses of back within this time, so the app is not closed by accident
const EXIT_WINDOW_MS = 2000;
let exitArmedUntil = 0;

/** First press: "Press back again to exit". A second press soon after leaves the app */
function confirmExit() {
  document.getElementById('exit-hint')?.remove();
  if (Date.now() < exitArmedUntil) {
    exitArmedUntil = 0;
    App.minimizeApp();
    return;
  }
  exitArmedUntil = Date.now() + EXIT_WINDOW_MS;
  const hint = document.createElement('div');
  hint.id = 'exit-hint';
  hint.setAttribute('role', 'status');
  hint.className =
    'animate-rise fixed left-1/2 -translate-x-1/2 bottom-8 z-[80] rounded-full bg-ink text-paper px-4 py-2.5 text-sm font-medium shadow-lg';
  hint.textContent = 'Press back again to exit';
  document.body.appendChild(hint);
  setTimeout(() => hint.remove(), EXIT_WINDOW_MS);
}

/** Status bar colours follow the app's light or dark theme */
function matchStatusBar() {
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = () => {
    StatusBar.setStyle({ style: dark.matches ? Style.Dark : Style.Light }).catch(() => {});
    StatusBar.setBackgroundColor({ color: dark.matches ? '#11141b' : '#f5f6f3' }).catch(() => {});
  };
  apply();
  dark.addEventListener('change', apply);
}

// --- Notifications (Firebase Cloud Messaging) -------------------------------------------------------------------

// Builds that include Firebase say so in the User-Agent (see mobile/capacitor.config.ts); calling the push plugin
// in a build without it would crash the app
const appHasFirebase = () => /\bHackcrewPush\b/.test(navigator.userAgent);

let appToken: string | null = null;

/** The version of the app on this phone, as in "1.3" */
export const installedVersion = async () => (await App.getInfo()).version;

/** Downloads the published app in the phone's browser: the app itself cannot save files */
export const downloadApp = () => Browser.open({ url: `${window.location.origin}/download/hackcrew.apk` });

/** Links this phone to the account, with its app version so the admin page can tell who has an old one */
async function registerPhone() {
  const appVersion = await installedVersion().catch(() => undefined);
  await api.addPushDevice({ kind: 'fcm', token: await fcmToken(), appVersion });
}

/** This phone's FCM token, asking Firebase for one if needed */
function fcmToken(): Promise<string> {
  if (appToken) return Promise.resolve(appToken);
  return new Promise((resolve, reject) => {
    const listeners = [
      PushNotifications.addListener('registration', ({ value }) => {
        appToken = value;
        finish(() => resolve(value));
      }),
      PushNotifications.addListener('registrationError', ({ error }) => finish(() => reject(new Error(error)))),
    ];
    const timer = setTimeout(() => finish(() => reject(new Error('Firebase did not answer'))), 15_000);
    function finish(settle: () => void) {
      clearTimeout(timer);
      listeners.forEach((l) => l.then((h) => h.remove()));
      settle();
    }
    PushNotifications.register().catch((err) => finish(() => reject(err)));
  });
}

export async function appPushState(): Promise<PushState> {
  if (!appHasFirebase()) return 'needs-install';
  if (!(await api.pushConfig()).app) return 'not-configured';
  const { receive } = await PushNotifications.checkPermissions();
  if (receive === 'denied') return 'blocked';
  return receive === 'granted' && pushOwner() ? 'on' : 'off';
}

export async function enableAppPush(userId: string): Promise<PushState> {
  if (!appHasFirebase()) return 'needs-install';
  if (!(await api.pushConfig()).app) return 'not-configured';
  let { receive } = await PushNotifications.checkPermissions();
  if (receive === 'prompt' || receive === 'prompt-with-rationale') receive = (await PushNotifications.requestPermissions()).receive;
  if (receive === 'denied') return 'blocked';
  if (receive !== 'granted') return 'off';
  await registerPhone();
  setPushOwner(userId);
  return 'on';
}

export async function disableAppPush(): Promise<PushState> {
  if (appHasFirebase() && appToken) await api.removePushDevice({ key: appToken }).catch(() => {});
  setPushOwner(null);
  return 'off';
}

export async function unlinkAppPush() {
  if (appHasFirebase() && appToken) await api.removePushDevice({ key: appToken });
}

export async function relinkAppPush(userId: string) {
  if (!appHasFirebase() || pushOwner() !== userId) return;
  if ((await PushNotifications.checkPermissions()).receive !== 'granted') return;
  await registerPhone();
}

/** A notification that arrives while the app is open: a banner at the top, which opens its page when tapped */
function showInAppBanner(title: string, body: string, url: string | undefined, router: AppRouter) {
  document.getElementById('push-banner')?.remove();
  const banner = document.createElement('button');
  banner.id = 'push-banner';
  banner.type = 'button';
  banner.className =
    'animate-rise fixed left-3 right-3 top-3 z-[80] text-left rounded-2xl bg-surface border border-rule shadow-lg px-4 py-3';
  const heading = document.createElement('span');
  heading.className = 'block text-sm font-semibold text-ink';
  heading.textContent = title;
  const text = document.createElement('span');
  text.className = 'block text-sm text-ink-2';
  text.textContent = body;
  banner.append(heading, text);
  banner.onclick = () => {
    banner.remove();
    if (url) router.navigate(url);
  };
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 6000);
}

function handlePushNotifications(router: AppRouter) {
  if (!appHasFirebase()) return;
  PushNotifications.createChannel({
    id: 'hackcrew',
    name: 'Hackcrew',
    description: 'Deadlines, invitations, friend requests and cards assigned to you',
    importance: 4,
  }).catch(() => {});
  // Tapped in the notification shade: open its page
  PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const url = (notification.data as { url?: string } | undefined)?.url;
    if (url) router.navigate(url);
  });
  // Arrived while the app is open: Android does not show it, so the app does, and the bell catches up
  PushNotifications.addListener('pushNotificationReceived', (notification) => {
    showInAppBanner(notification.title ?? 'Hackcrew', notification.body ?? '', (notification.data as { url?: string })?.url, router);
    window.dispatchEvent(new Event('hackathons-changed'));
  });
}

export function initNative(router: AppRouter) {
  document.documentElement.classList.add('native-app');
  handleBackButton(router);
  handlePushNotifications(router);
  handleLinks();
  matchStatusBar();
  // Also reports, once, the link that started the app. App.getLaunchUrl() would repeat that link every time the
  // page reloads, so it is not used
  App.addListener('appUrlOpen', ({ url }) => {
    if (url.startsWith(RETURN_PREFIX)) finishBrowserSignIn(url);
    else openSiteLink(url, router);
  });
  SplashScreen.hide().catch(() => {});
}
