import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { startMonitoring } from '@/lib/monitoring';
import { createBrowserRouter, redirect } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { api, ApiError, safeNextPath, type CurrentUser } from '@/lib/api';
import { AppLoading } from '@/components/Loading';
import { RootLayout, RouteError } from '@/components/RootLayout';
import { initPwa, isNativeApp } from '@/lib/pwa';
import { saveAppCode, startOfflineSync } from '@/lib/offline';
import './index.css';

initPwa();

/**
 * The visitor's account, or null when signed out. Only "signed out" counts as no: a server that is down is shown
 * as an error. Once this tab knows the account, pages open without waiting for the server; the page's own requests
 * still send people to sign in if the session has ended in the meantime
 */
async function account() {
  // The header on every signed-in page refreshes the account, so there is no need to ask again here
  const known = api.cached.me();
  if (known) return known;
  try {
    return await api.me();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

const isSignedIn = async () => (await account()) !== null;

// Pages that need an account send signed-out visitors to /login (and back afterwards), and an account that
// signed up through Google or GitHub to choose its password first
const requireAuth = async ({ request }: { request: Request }) => {
  const user = await account();
  const url = new URL(request.url);
  const next = encodeURIComponent(url.pathname + url.search);
  if (!user) throw redirect(`/login?next=${next}`);
  if (needsPassword(user)) throw redirect(`/set-password?next=${next}`);
  return null;
};

// Only for the step above: everyone else moves on
const requirePasswordStep = async ({ request }: { request: Request }) => {
  const user = await account();
  if (!user) throw redirect('/login');
  if (!needsPassword(user)) throw redirect(safeNextPath(new URL(request.url).searchParams.get('next')) ?? '/dashboard');
  return null;
};

const needsPassword = (user: CurrentUser) => !user.isDemo && user.emailVerified && !user.hasPassword && (user.hasGoogle || user.hasGithub);

// /login skips ahead when already signed in; if the server cannot be reached the form still shows
const redirectIfSignedIn = async ({ request }: { request: Request }) => {
  const next = safeNextPath(new URL(request.url).searchParams.get('next'));
  if (await isSignedIn().catch(() => false)) throw redirect(next ?? '/dashboard');
  return null;
};

// The home page is for new visitors; signed-in people go straight to their hackathons. If the server cannot
// be reached, the home page still shows
const homeOrDashboard = async () => {
  if (await isSignedIn().catch(() => false)) throw redirect('/dashboard');
  // The Android app was installed on purpose: straight to signing in, without the introduction
  if (isNativeApp()) throw redirect('/login');
  return null;
};

// Each page's code is downloaded when it is first opened, so the app starts faster
const page = (load: () => Promise<{ default: ComponentType }>) => async () => ({ Component: (await load()).default });

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <AppLoading />,
    children: [
      { path: '/', lazy: page(() => import('@/pages/HomePage')), loader: homeOrDashboard },
      { path: '/login', lazy: page(() => import('@/pages/LoginPage')), loader: redirectIfSignedIn },
      { path: '/dashboard', lazy: page(() => import('@/pages/DashboardPage')), loader: requireAuth },
      { path: '/dashboard/hackathons/:id', lazy: page(() => import('@/pages/HackathonPage')), loader: requireAuth },
      { path: '/projects', lazy: page(() => import('@/pages/ProjectsPage')), loader: requireAuth },
      { path: '/projects/:id', lazy: page(() => import('@/pages/ProjectPage')), loader: requireAuth },
      { path: '/profile', lazy: page(() => import('@/pages/ProfilePage')), loader: requireAuth },
      { path: '/tasks', lazy: page(() => import('@/pages/TasksPage')), loader: requireAuth },
      { path: '/stats', lazy: page(() => import('@/pages/StatsPage')), loader: requireAuth },
      { path: '/friends', lazy: page(() => import('@/pages/FriendsPage')), loader: requireAuth },
      { path: '/discover', lazy: page(() => import('@/pages/DiscoverPage')), loader: requireAuth },
      { path: '/admin', lazy: page(() => import('@/pages/AdminPage')), loader: requireAuth },
      // Reached from emails, so they work whether or not the person is signed in
      { path: '/verify-email', lazy: page(() => import('@/pages/VerifyEmailPage')) },
      { path: '/forgot-password', lazy: page(() => import('@/pages/ForgotPasswordPage')) },
      { path: '/reset-password', lazy: page(() => import('@/pages/ResetPasswordPage')) },
      { path: '/set-password', lazy: page(() => import('@/pages/SetPasswordPage')), loader: requirePasswordStep },
      // Links in Firebase's verification and reset emails
      { path: '/auth-action', lazy: page(() => import('@/pages/AuthActionPage')) },
      { path: '/invite/:token', lazy: page(() => import('@/pages/InvitePage')) },
      // Public profiles can be read by anyone with the link
      // A finished project's own page, the same way
      { path: '/p/:id', lazy: page(() => import('@/pages/PublicProjectPage')) },
      { path: '/u/:handle', lazy: page(() => import('@/pages/PublicProfilePage')) },
      { path: '*', lazy: page(() => import('@/pages/NotFoundPage')) },
    ],
  },
]);

// A notification tapped while Hackcrew is open in a tab: the service worker asks the page to go there
navigator.serviceWorker?.addEventListener('message', (e: MessageEvent<{ type?: string; url?: string }>) => {
  if (e.data?.type !== 'OPEN_URL' || !e.data.url) return;
  const url = new URL(e.data.url, window.location.origin);
  if (url.origin === window.location.origin) router.navigate(url.pathname + url.search);
});

// Android app only: back button, links, status bar and Google or GitHub sign-in (never downloaded on the website)
if (isNativeApp()) import('@/lib/native').then((m) => m.initNative(router));

void startMonitoring();
startOfflineSync();
// The pages that work offline, downloaded once a signed-in page has had time to settle
setTimeout(() => {
  if (!api.cached.me()) return;
  void saveAppCode(() =>
    Promise.all([
      import('@/pages/DashboardPage'),
      import('@/pages/HackathonPage'),
      import('@/pages/TasksPage'),
      import('@/pages/ProjectsPage'),
      import('@/pages/ProjectPage'),
    ])
  );
}, 5000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
