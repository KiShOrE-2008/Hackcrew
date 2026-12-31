import { countQueued, eraseCount, eraseOffline, eraseSaved, isKept, ME_URL, patchMyTasks, queueChange, readSaved, save, saveChanged, sendQueued } from './offline';
import {
  AiEvent,
  AiQuestion,
  AiStatus,
  AiTask,
  AiWriteUp,
  AppNotification,
  AttachmentView,
  BoardColumn,
  CertificateView,
  ChatMessage,
  CommentView,
  DiscordChannel,
  DiscordCode,
  DiscoverEvent,
  EventImport,
  FreeRange,
  FriendsOverview,
  GitHubAccess,
  GitHubRepoChoice,
  HackathonMoney,
  HackathonView,
  JoinLink,
  LeaderboardRow,
  LinkCheck,
  Milestone,
  MyProjectTask,
  MyTask,
  PersonSummary,
  ProjectCandidate,
  ProjectInvite,
  ProjectSummary,
  ProjectTask,
  ProjectView,
  ProfileSettings,
  PublicProfile,
  PublicProject,
  SearchResults,
  ShowcaseSettings,
  TeamActivity,
  TeammateHours,
  TeammateCandidate,
  TeamInvite,
  JudgingItem
} from './types';

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  hasPassword: boolean;
  hasGoogle: boolean;
  hasGithub: boolean;
  emailVerified: boolean;
  isDemo: boolean;
  // May open the admin page
  isAdmin?: boolean;
  canChangeEmail?: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface SignedInDevice {
  id: string;
  device: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export class ApiError extends Error {
  // data carries extra fields from the error response, e.g. the latest hackathon on a 409 edit conflict
  constructor(
    message: string,
    public status: number,
    public data: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

/** The newer copy of a hackathon sent back when a teammate saved changes first */
export function conflictCopy(err: unknown): HackathonView | null {
  return err instanceof ApiError && err.status === 409 && err.data.hackathon ? (err.data.hackathon as HackathonView) : null;
}

/** Only same-site paths are allowed as a place to return to after signing in */
export function safeNextPath(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : null;
}

// Requests in flight, so the loading bar can show while the app waits on the server
let inFlight = 0;
const announceActivity = () => window.dispatchEvent(new CustomEvent('api-activity', { detail: inFlight }));

/** Error status 0: the request never reached the server (offline, or the server is down) */
export const NETWORK_ERROR = 0;

/*
 * The last answer to every GET, so a page you come back to shows at once and refreshes in the background
 * (api.cached). Any change (POST, PATCH, DELETE: edits, deletes, sign-in, sign-out) and any 401 clears it all,
 * so nothing out of date or from another account is shown after an edit
 */
const recent = new Map<string, unknown>();
const recentlyLoaded = <T,>(url: string) => recent.get(url) as T | undefined;
// Counts changes, so a read that was already under way when something changed is not remembered
let changes = 0;

/** The browser's time zone, which the server keeps for activity days and reminder times */
const timeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

interface RequestOptions extends RequestInit {
  // Does not show the loading bar
  background?: boolean;
  // Chat traffic: neither remembered nor a reason to forget the pages' remembered answers
  live?: boolean;
}

async function request<T>(url: string, init?: RequestOptions): Promise<T> {
  const { background, live, ...options } = init ?? {};
  const isRead = (options.method ?? 'GET').toUpperCase() === 'GET';
  if (!isRead && !live) {
    changes++;
    recent.clear();
  }
  // Changes made offline go first, so this read already includes them
  if (isRead && isKept(url) && navigator.onLine !== false && (await countQueued())) await sendQueued();
  const changesAtStart = changes;
  const erasedAtStart = eraseCount();
  if (!background) {
    inFlight++;
    announceActivity();
  }
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', 'X-Time-Zone': timeZone(), ...options.headers },
    });
  } catch {
    // Without a connection, the copy kept on this device
    const saved = isRead && isKept(url) ? await readSaved(url) : undefined;
    if (saved) {
      window.dispatchEvent(new CustomEvent('offline-copy', { detail: saved.savedAt }));
      return saved.body as T;
    }
    throw new ApiError(
      navigator.onLine === false
        ? 'You are offline. Check your internet connection and try again.'
        : 'Hackcrew could not be reached. Check your connection and try again.',
      NETWORK_ERROR
    );
  } finally {
    if (!background) {
      inFlight--;
      announceActivity();
    }
  }
  const body = await res.json().catch(() => ({}));
  if (!isRead && !live) {
    // A change that finished also makes reads started during it out of date
    changes++;
    recent.clear();
  }
  if (res.status === 401) {
    recent.clear();
    void eraseSaved();
  }
  if (!res.ok) {
    // An expired session sends the user back to sign in, then returns them to this page
    if (res.status === 401 && typeof window !== 'undefined' && !url.startsWith('/api/auth/')) {
      const here = window.location.pathname + window.location.search;
      window.location.href = `/login?expired=1&next=${encodeURIComponent(here)}`;
    }
    throw new ApiError(body.error || `Request failed (${res.status})`, res.status, body);
  }
  if (isRead && !live && changes === changesAtStart) recent.set(url, body);
  if (erasedAtStart !== eraseCount()) return body as T;
  if (isRead && isKept(url)) {
    // Changes still waiting to be sent are not in this answer; the copy on this device has them
    if (url !== ME_URL && (await countQueued())) return ((await readSaved(url))?.body ?? body) as T;
    // Nor is a change that started after this was asked for
    if (changes === changesAtStart) void save(url, body);
  } else if (body.hackathon?.id && url.startsWith('/api/hackathons/')) void saveChanged('hackathon', body.hackathon);
  else if (body.project?.id && url.startsWith('/api/projects/')) void saveChanged('project', body.project);
  return body as T;
}

/**
 * A change that also works offline: when the server cannot be reached it waits in the queue, and the copy on this
 * device is changed in the meantime. Null when there is no copy here to change
 */
async function orLater<T extends { id: string }>(
  kind: 'hackathon' | 'project',
  id: string,
  taskUrl: string,
  body: object,
  send: () => Promise<T>,
  apply: (item: T) => T
): Promise<T | null> {
  try {
    return await send();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === NETWORK_ERROR)) throw err;
    // The copy first: once the change shows as waiting, reopening the page must already show it
    const own = (await readSaved(`/api/${kind}s/${id}`))?.body as Record<string, T> | undefined;
    const item = own?.[kind];
    const changed = item ? apply(item) : null;
    if (changed) await saveChanged(kind, changed);
    try {
      await queueChange(taskUrl, body);
    } catch {
      if (item) await saveChanged(kind, item);
      throw err;
    }
    return changed;
  }
}

/** The fields the server accepts; it assigns id, code and role itself */
function toInput(h: HackathonView) {
  const { id: _id, code: _code, role: _role, ...input } = h;
  return input;
}

const hackathonUrl = (id: string, rest = '') => `/api/hackathons/${encodeURIComponent(id)}${rest}`;
const projectUrl = (id: string, rest = '') => `/api/projects/${encodeURIComponent(id)}${rest}`;
const discordUrl = (kind: 'hackathon' | 'project', id: string) => (kind === 'project' ? projectUrl : hackathonUrl)(id, '/discord');

/** Project fields the server accepts when creating or editing a project */
export type ProjectDetails = Pick<
  ProjectView,
  'title' | 'tagline' | 'description' | 'status' | 'techStack' | 'links' | 'startDate' | 'targetDate'
> & { hackathonId: string | null };

export type TaskFields = Pick<
  ProjectTask,
  'title' | 'notes' | 'column' | 'priority' | 'assigneeId' | 'dueDate' | 'milestoneId' | 'pullRequest'
>;

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const projectOf = (r: { project: ProjectView }) => r.project;

export interface PushConfig {
  // The server's VAPID key for browsers, or null when browser notifications are not set up
  webPublicKey: string | null;
  // Whether the Android app can get notifications (Firebase is set up)
  app: boolean;
  // Whether the Telegram bot is set up
  telegram: boolean;
}

/** Phones with an older Android app than the published one, for the reinstall notification */
export interface AdminAppUpdate {
  version: string;
  // Whether the server can send to phones (Firebase is set up)
  ready: boolean;
  waiting: number;
  notified: number;
}

export interface AdminOverview {
  accounts: number;
  demoAccounts: number;
  hackathons: number;
  projects: number;
  listings: number;
  signups: { day: string; count: number }[];
}

export interface AdminReport {
  id: string;
  title: string;
  websiteLink: string;
  submissionDeadline: string;
  listedBy: string;
  listedByEmail: string;
  reports: number;
  reasons: string[];
  lastReportedAt: string | null;
}

export type PushTopic = 'friends' | 'invites' | 'tasks' | 'deadlines' | 'activity' | 'chat';

export interface PushSettings {
  prefs: Record<PushTopic, boolean>;
  devices: { id: string; kind: 'web' | 'fcm' | 'telegram' | 'discord'; key: string; label: string; createdAt: string }[];
}

let pushConfigOnce: Promise<PushConfig> | null = null;

export const api = {
  /** What these GETs last returned in this tab, if nothing has changed since; for showing a page at once */
  cached: {
    me: () => recentlyLoaded<{ user: CurrentUser }>('/api/auth/me')?.user,
    notifications: () => recentlyLoaded<{ notifications: AppNotification[] }>('/api/notifications')?.notifications,
    hackathons: () => recentlyLoaded<{ hackathons: HackathonView[] }>('/api/hackathons')?.hackathons,
    hackathon: (id: string) => recentlyLoaded<{ hackathon: HackathonView }>(hackathonUrl(id))?.hackathon,
    projects: () => recentlyLoaded<{ projects: ProjectSummary[] }>('/api/projects')?.projects,
    project: (id: string) => recentlyLoaded<{ project: ProjectView }>(projectUrl(id))?.project,
    myTasks: () => recentlyLoaded<{ tasks: MyTask[] }>('/api/hackathons/my-tasks')?.tasks,
    myProjectTasks: () => recentlyLoaded<{ tasks: MyProjectTask[] }>('/api/projects/my-tasks')?.tasks,
  },
  me: () => request<{ user: CurrentUser }>('/api/auth/me').then((r) => r.user),
  // login is an email address or a username
  login: (login: string, password: string) =>
    request<{ user: CurrentUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login, password }),
    }),
  signup: (name: string, email: string, password: string, username?: string) =>
    request<{ user: CurrentUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, ...(username ? { username } : {}) }),
    }),
  logout: async () => {
    // Off this device first, even if the server cannot be reached
    await eraseOffline();
    return request<{ ok: true }>('/api/auth/logout', { method: 'POST' });
  },
  updateProfile: (changes: { name?: string; username?: string }) =>
    request<{ user: CurrentUser }>('/api/auth/me', { method: 'PATCH', body: JSON.stringify(changes) }).then(
      (r) => r.user
    ),
  changePassword: (currentPassword: string | undefined, newPassword: string) =>
    request<{ user: CurrentUser }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }).then((r) => r.user),
  disconnectProvider: (provider: 'google' | 'github') =>
    request<{ user: CurrentUser }>(`/api/auth/${provider}`, { method: 'DELETE' }).then((r) => r.user),
  logoutAll: async () => {
    const done = await request<{ ok: true }>('/api/auth/logout-all', { method: 'POST' });
    await eraseOffline();
    return done;
  },
  deleteAccount: async (confirmEmail: string, password?: string) => {
    const done = await request<{ ok: true }>('/api/auth/me', { method: 'DELETE', body: JSON.stringify({ confirmEmail, password }) });
    await eraseOffline();
    return done;
  },
  changeEmail: (newEmail: string, password?: string) =>
    request<{ ok: true }>('/api/auth/email', { method: 'POST', body: JSON.stringify({ newEmail, password }) }),
  sessions: () => request<{ sessions: SignedInDevice[] }>('/api/auth/sessions').then((r) => r.sessions),
  endSession: (id: string) => request<{ ok: true }>(`/api/auth/sessions/${id}`, { method: 'DELETE' }),
  setStuck: (id: string, taskId: string, stuck: boolean) =>
    request<{ hackathon: HackathonView }>(`/api/hackathons/${id}/tasks/${taskId}/stuck`, { method: 'POST', body: JSON.stringify({ stuck }) }).then((r) => r.hackathon),
  saveJudging: (id: string, items: JudgingItem[]) =>
    request<{ judging: JudgingItem[] }>(`/api/hackathons/${id}/judging`, { method: 'PUT', body: JSON.stringify({ items }) }).then((r) => r.judging),
  copyTeam: (id: string, fromId: string) =>
    request<{ hackathon: HackathonView; added: number }>(`/api/hackathons/${id}/team/copy`, { method: 'POST', body: JSON.stringify({ fromId }) }),
  chatToTask: (kind: 'hackathon' | 'project', id: string, messageId: string) =>
    request<{ title: string }>(`/api/chat/${kind}/${id}/${messageId}/task`, { method: 'POST' }),
  resendVerification: () => request<{ ok: true }>('/api/auth/resend-verification', { method: 'POST' }),
  verifyEmail: (token: string) =>
    request<{ ok: true }>('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) }),
  forgotPassword: (email: string) =>
    request<{ ok: true }>('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  // The one-time code from a link in Firebase's verification or reset email (see AuthActionPage)
  firebaseAction: (
    action: { mode: 'verifyEmail' | 'checkReset'; oobCode: string } | { mode: 'resetPassword'; oobCode: string; newPassword: string }
  ) => request<{ ok?: true; email?: string; user?: CurrentUser }>('/api/auth/firebase-action', send('POST', action)),
  resetPassword: (token: string, newPassword: string) =>
    request<{ user: CurrentUser }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    }).then((r) => r.user),
  // Android app: finishes a Google or GitHub sign-in from the one-time code and the secret the app kept
  appLogin: (token: string, verifier: string) =>
    request<{ user: CurrentUser }>('/api/auth/app-login', { method: 'POST', body: JSON.stringify({ token, verifier }) }).then(
      (r) => r.user
    ),
  demo: () => request<{ user: CurrentUser }>('/api/auth/demo', { method: 'POST' }).then((r) => r.user),

  listHackathons: () =>
    request<{ hackathons: HackathonView[] }>('/api/hackathons').then((r) => r.hackathons),
  getHackathon: (id: string) =>
    request<{ hackathon: HackathonView }>(`/api/hackathons/${encodeURIComponent(id)}`).then((r) => r.hackathon),
  calendarFeed: () => request<{ active: boolean }>('/api/calendar/feed'),
  createCalendarFeed: () => request<{ url: string }>('/api/calendar/feed', { method: 'POST' }).then((r) => r.url),
  deleteCalendarFeed: () => request<{ ok: true }>('/api/calendar/feed', { method: 'DELETE' }),
  fileConfig: () => request<{ enabled: boolean; maxBytes: number }>('/api/files/config', { background: true }),
  files: (kind: 'hackathon' | 'project', id: string, itemId: string) =>
    request<{ files: AttachmentView[]; enabled: boolean }>(
      `/api/files/list/${kind}/${encodeURIComponent(id)}/${encodeURIComponent(itemId)}`
    ),
  recordFile: (file: { kind: 'hackathon' | 'project'; id: string; itemId: string; url: string; pathname: string; name: string }) =>
    request<{ file: AttachmentView }>('/api/files', { method: 'POST', body: JSON.stringify(file) }).then((r) => r.file),
  deleteFile: (fileId: string) => request<{ ok: true }>(`/api/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }),
  fileUrl: (fileId: string) => `/api/files/download/${encodeURIComponent(fileId)}`,
  commentCounts: (kind: 'hackathon' | 'project', id: string) =>
    request<{ counts: Record<string, number> }>(`/api/comments/${kind}/${encodeURIComponent(id)}/counts`, { background: true }).then(
      (r) => r.counts
    ),
  comments: (kind: 'hackathon' | 'project', id: string, itemId: string) =>
    request<{ comments: CommentView[] }>(`/api/comments/${kind}/${encodeURIComponent(id)}/${encodeURIComponent(itemId)}`).then(
      (r) => r.comments
    ),
  addComment: (kind: 'hackathon' | 'project', id: string, itemId: string, text: string) =>
    request<{ comment: CommentView }>(`/api/comments/${kind}/${encodeURIComponent(id)}/${encodeURIComponent(itemId)}`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }).then((r) => r.comment),
  deleteComment: (commentId: string) => request<{ ok: true }>(`/api/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' }),
  followEvent: (eventId: string, on: boolean) =>
    request<{ following: boolean }>(`/api/events/${encodeURIComponent(eventId)}/follow`, send('PUT', { on })),
  leaderboard: () => request<{ joined: boolean; rows: LeaderboardRow[] }>('/api/friends/leaderboard'),
  joinLeaderboard: (joined: boolean) => request<{ joined: boolean }>('/api/friends/leaderboard', send('PUT', { joined })),
  reportEvent: (eventId: string, reason: 'spam' | 'wrong' | 'other') =>
    request<{ ok: true }>(`/api/events/${encodeURIComponent(eventId)}/report`, { method: 'POST', body: JSON.stringify({ reason }) }),
  adminOverview: () => request<AdminOverview>('/api/admin/overview'),
  adminAppUpdate: () => request<AdminAppUpdate>('/api/admin/app-update'),
  adminNotifyOldApps: () => request<AdminAppUpdate & { sent: number }>('/api/admin/app-update', { method: 'POST' }),
  adminReports: () => request<{ reports: AdminReport[] }>('/api/admin/reports').then((r) => r.reports),
  adminClearReports: (eventId: string) =>
    request<{ ok: true }>(`/api/admin/events/${encodeURIComponent(eventId)}/clear`, { method: 'POST' }),
  adminRemoveEvent: (eventId: string) => request<{ ok: true }>(`/api/admin/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' }),
  discoverEvents: (q: string) =>
    request<{ events: DiscoverEvent[] }>(`/api/events?q=${encodeURIComponent(q)}`).then((r) => r.events),
  listHackathon: (hackathonId: string) =>
    request<{ event: DiscoverEvent }>(`/api/events/from-hackathon/${encodeURIComponent(hackathonId)}`, { method: 'POST' }).then(
      (r) => r.event
    ),
  unlistEvent: (eventId: string) => request<{ ok: true }>(`/api/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' }),
  addDiscoverEvent: (eventId: string) =>
    request<{ hackathon: HackathonView }>(`/api/events/${encodeURIComponent(eventId)}/add`, { method: 'POST' }).then(
      (r) => r.hackathon
    ),
  addExpense: (id: string, expense: { title: string; amount: number; paidBy: string; splitAmong: string[]; currency: string }) =>
    request<{ money: HackathonMoney }>(hackathonUrl(id, '/expenses'), send('POST', expense)).then((r) => r.money),
  removeExpense: (id: string, expenseId: string) =>
    request<{ money: HackathonMoney }>(hackathonUrl(id, `/expenses/${encodeURIComponent(expenseId)}`), send('DELETE')).then((r) => r.money),
  saveMoney: (id: string, settings: Pick<HackathonMoney, 'currency' | 'prize'>) =>
    request<{ money: HackathonMoney }>(hackathonUrl(id, '/money'), send('PUT', settings)).then((r) => r.money),
  // The team lead's join code; null when there is none
  aiStatus: () => request<AiStatus>('/api/ai', { background: true }),
  aiTasks: (hackathonId: string) => request<{ tasks: AiTask[] }>(`/api/ai/tasks/${encodeURIComponent(hackathonId)}`, send('POST')).then((r) => r.tasks),
  aiWriteUp: (projectId: string) =>
    request<{ writeUp: AiWriteUp }>(`/api/ai/write-up/${encodeURIComponent(projectId)}`, send('POST')).then((r) => r.writeUp),
  aiQuestions: (projectId: string) =>
    request<{ questions: AiQuestion[] }>(`/api/ai/questions/${encodeURIComponent(projectId)}`, send('POST')).then((r) => r.questions),
  aiEvent: (text: string) => request<{ event: AiEvent }>('/api/ai/event', send('POST', { text })).then((r) => r.event),
  importEvent: (link: string) => request<{ event: EventImport }>('/api/import-event', send('POST', { link })).then((r) => r.event),
  // The person's own Discord, for the bot's commands
  discordAccount: () => request<{ ready: boolean; name: string | null }>('/api/discord', { background: true }),
  linkDiscord: () => request<DiscordCode>('/api/discord/link', send('POST')),
  unlinkDiscord: () => request<{ ok: true }>('/api/discord/link', send('DELETE')),
  // Notifications as private messages from the bot; turned off by removing the device
  startDiscordMessages: () => request<{ ok: true }>('/api/discord/messages', send('POST')),
  // The channel the updates of a hackathon or project go to
  discordChannel: (kind: 'hackathon' | 'project', id: string) =>
    request<{ ready: boolean; channel: DiscordChannel | null }>(discordUrl(kind, id), { background: true }),
  connectDiscordChannel: (kind: 'hackathon' | 'project', id: string) => request<DiscordCode>(discordUrl(kind, id), send('POST')),
  disconnectDiscordChannel: (kind: 'hackathon' | 'project', id: string) => request<{ ok: true }>(discordUrl(kind, id), send('DELETE')),
  joinLink: (id: string) => request<{ link: JoinLink | null }>(hackathonUrl(id, '/join-link')).then((r) => r.link),
  createJoinLink: (id: string) => request<{ link: JoinLink }>(hackathonUrl(id, '/join-link'), send('POST')).then((r) => r.link),
  deleteJoinLink: (id: string) => request<{ ok: true }>(hackathonUrl(id, '/join-link'), send('DELETE')),
  teamHours: (id: string) =>
    request<{ people: TeammateHours[] }>(hackathonUrl(id, '/availability'), { background: true }).then((r) => r.people),
  saveMyHours: (id: string, ranges: FreeRange[]) =>
    request<{ people: TeammateHours[] }>(hackathonUrl(id, '/availability'), { ...send('PUT', { ranges }), background: true }).then((r) => r.people),
  checkLinks: (id: string) => request<{ checks: LinkCheck[] }>(hackathonUrl(id, '/check-links'), send('POST')).then((r) => r.checks),
  certificates: (hackathonId: string) =>
    request<{ certificates: CertificateView[]; uploads: boolean }>(`/api/certificates/list/${encodeURIComponent(hackathonId)}`, { background: true }),
  addCertificate: (
    hackathonId: string,
    certificate: { name: string; onProfile: boolean; link?: string; file?: { url: string; pathname: string } }
  ) =>
    request<{ certificate: CertificateView }>(`/api/certificates/${encodeURIComponent(hackathonId)}`, send('POST', certificate)).then(
      (r) => r.certificate
    ),
  showCertificate: (id: string, onProfile: boolean) =>
    request<{ ok: true }>(`/api/certificates/${encodeURIComponent(id)}`, send('PATCH', { onProfile })),
  deleteCertificate: (id: string) => request<{ ok: true }>(`/api/certificates/${encodeURIComponent(id)}`, send('DELETE')),
  // Not remembered: every letter typed is a search of its own
  searchEverything: (q: string) => request<SearchResults>(`/api/search?q=${encodeURIComponent(q)}`, { background: true, live: true }),
  chat: (kind: 'hackathon' | 'project', id: string, query: { since?: string; before?: string; here?: boolean }) => {
    const q = new URLSearchParams({
      ...(query.since ? { since: query.since } : {}),
      ...(query.before ? { before: query.before } : {}),
      ...(query.here ? { here: '1' } : {}),
    });
    return request<{ messages: ChatMessage[]; next: string; more: boolean }>(`/api/chat/${kind}/${encodeURIComponent(id)}?${q}`, {
      background: true,
      live: true,
    });
  },
  chatUnread: () =>
    request<{ rooms: { id: string; kind: 'hackathon' | 'project'; count: number }[] }>('/api/chat/unread', { background: true, live: true }).then(
      (r) => r.rooms
    ),
  sendChat: (kind: 'hackathon' | 'project', id: string, text: string) =>
    request<{ message: ChatMessage }>(`/api/chat/${kind}/${encodeURIComponent(id)}`, { ...send('POST', { text }), live: true }).then(
      (r) => r.message
    ),
  editChat: (kind: 'hackathon' | 'project', id: string, messageId: string, text: string) =>
    request<{ message: ChatMessage }>(`/api/chat/${kind}/${encodeURIComponent(id)}/${messageId}`, { ...send('PATCH', { text }), live: true }).then(
      (r) => r.message
    ),
  deleteChat: (kind: 'hackathon' | 'project', id: string, messageId: string) =>
    request<{ message: ChatMessage }>(`/api/chat/${kind}/${encodeURIComponent(id)}/${messageId}`, { ...send('DELETE'), live: true }).then(
      (r) => r.message
    ),
  addIdea: (id: string, idea: { title: string; description: string }) =>
    request<{ hackathon: HackathonView }>(`/api/hackathons/${encodeURIComponent(id)}/ideas`, { method: 'POST', body: JSON.stringify(idea) }).then(
      (r) => r.hackathon
    ),
  voteIdea: (id: string, ideaId: string) =>
    request<{ hackathon: HackathonView }>(`/api/hackathons/${encodeURIComponent(id)}/ideas/${encodeURIComponent(ideaId)}/vote`, {
      method: 'POST',
    }).then((r) => r.hackathon),
  removeIdea: (id: string, ideaId: string) =>
    request<{ hackathon: HackathonView }>(`/api/hackathons/${encodeURIComponent(id)}/ideas/${encodeURIComponent(ideaId)}`, {
      method: 'DELETE',
    }).then((r) => r.hackathon),
  chooseIdea: (id: string, ideaId: string) =>
    request<{ hackathon: HackathonView }>(`/api/hackathons/${encodeURIComponent(id)}/ideas/${encodeURIComponent(ideaId)}/choose`, {
      method: 'POST',
    }).then((r) => r.hackathon),
  getTeamActivity: (id: string) =>
    request<{ activity: TeamActivity[] }>(`/api/hackathons/${encodeURIComponent(id)}/activity`).then((r) => r.activity),
  createHackathon: (h: HackathonView) =>
    request<{ hackathon: HackathonView }>('/api/hackathons', {
      method: 'POST',
      body: JSON.stringify(toInput(h)),
    }).then((r) => r.hackathon),
  importHackathons: (list: HackathonView[]) =>
    request<{ hackathons: HackathonView[] }>('/api/hackathons/import', {
      method: 'POST',
      body: JSON.stringify({ hackathons: list.map(toInput) }),
    }).then((r) => r.hackathons),
  loadSampleHackathons: () =>
    request<{ hackathons: HackathonView[] }>('/api/hackathons/samples', { method: 'POST' }).then(
      (r) => r.hackathons
    ),
  updateHackathon: (h: HackathonView) =>
    request<{ hackathon: HackathonView }>(`/api/hackathons/${encodeURIComponent(h.id)}`, {
      method: 'PUT',
      body: JSON.stringify(toInput(h)),
    }).then((r) => r.hackathon),
  deleteHackathon: (id: string) => request<{ ok: true }>(hackathonUrl(id), { method: 'DELETE' }),
  setTaskDone: (id: string, taskId: string, completed: boolean) =>
    orLater<HackathonView>(
      'hackathon',
      id,
      hackathonUrl(id, `/tasks/${encodeURIComponent(taskId)}`),
      { completed },
      () =>
        request<{ hackathon: HackathonView }>(hackathonUrl(id, `/tasks/${encodeURIComponent(taskId)}`), send('PATCH', { completed })).then(
          (r) => r.hackathon
        ),
      (h) => {
        const tasks = h.tasks.map((t) => (t.id === taskId ? { ...t, completed } : t));
        const total = tasks.reduce((n, t) => n + t.weight, 0);
        const done = tasks.filter((t) => t.completed).reduce((n, t) => n + t.weight, 0);
        void patchMyTasks('hackathon', taskId, { completed });
        return { ...h, tasks, completion: total ? Math.round((done / total) * 100) : 0 };
      }
    ),
  inviteTeammate: (id: string, email: string, role: string) =>
    request<{ hackathon: HackathonView; emailed: boolean }>(hackathonUrl(id, '/team'), {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    }),
  removeTeammate: (id: string, operativeId: string) =>
    request<{ hackathon: HackathonView | null; left: boolean }>(
      hackathonUrl(id, `/team/${encodeURIComponent(operativeId)}`),
      { method: 'DELETE' }
    ),
  setTeammateRole: (id: string, operativeId: string, role: string) =>
    request<{ hackathon: HackathonView }>(hackathonUrl(id, `/team/${encodeURIComponent(operativeId)}`), {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  emailTeam: (id: string, note: string) =>
    request<{ sent: number }>(hackathonUrl(id, '/email-team'), { method: 'POST', body: JSON.stringify({ note }) }),
  calendarUrl: (id?: string) => (id ? hackathonUrl(id, '/calendar.ics') : '/api/hackathons/calendar.ics'),
  myTasks: () => request<{ tasks: MyTask[] }>('/api/hackathons/my-tasks').then((r) => r.tasks),

  // Polled in the background, so it never shows the loading bar
  // Device notifications (lib/push.ts). The config rarely changes, so it is asked for once per page load
  pushConfig: () =>
    (pushConfigOnce ??= request<PushConfig>('/api/push/config').catch((err) => {
      pushConfigOnce = null;
      throw err;
    })),
  pushSettings: () => request<PushSettings>('/api/push'),
  addPushDevice: (device: { kind: 'web'; subscription: PushSubscriptionJSON } | { kind: 'fcm'; token: string; appVersion?: string }) =>
    request<{ ok: true }>('/api/push/devices', send('POST', device)),
  removePushDevice: (which: { key: string } | { id: string }) => request<{ ok: true }>('/api/push/devices', send('DELETE', which)),
  setPushPrefs: (prefs: Partial<PushSettings['prefs']>) =>
    request<{ prefs: PushSettings['prefs'] }>('/api/push/prefs', send('PATCH', prefs)).then((r) => r.prefs),
  // A one-time link that opens the Telegram bot and connects the chat to this account
  telegramLink: () => request<{ url: string; bot: string; minutes: number }>('/api/telegram/link', send('POST')),
  sendTestPush: () => request<{ devices: number; sent: number }>('/api/push/test', send('POST')),
  notifications: () =>
    request<{ notifications: AppNotification[] }>('/api/notifications', { background: true }).then((r) => r.notifications),
  markNotificationsRead: () => request<{ ok: true }>('/api/notifications/read-all', { method: 'POST' }),

  myProfile: () => request<{ profile: ProfileSettings }>('/api/profile/me').then((r) => r.profile),
  updateMyProfile: (changes: {
    isPublic?: boolean;
    handle?: string;
    bio?: string;
    hiddenHackathonIds?: string[];
    shownProjectIds?: string[];
    links?: Record<string, string>;
    lookingForTeam?: boolean;
    skills?: string[];
  }) =>
    request<{ profile: ProfileSettings }>('/api/profile/me', { method: 'PATCH', body: JSON.stringify(changes) }).then(
      (r) => r.profile
    ),
  searchTeammates: (q: string) =>
    request<{ people: TeammateCandidate[] }>(`/api/profile/teammates/search?q=${encodeURIComponent(q)}`).then((r) => r.people),
  publicProject: (id: string) =>
    request<{ project: PublicProject }>(`/api/showcase/${encodeURIComponent(id)}`).then((r) => r.project),
  showcaseImageUrl: (id: string, fileId: string) => `/api/showcase/${encodeURIComponent(id)}/images/${encodeURIComponent(fileId)}`,
  showcase: (id: string) => request<ShowcaseSettings>(projectUrl(id, '/showcase')),
  saveShowcase: (id: string, settings: { on: boolean; screenshots: string[] }) =>
    request<ShowcaseSettings>(projectUrl(id, '/showcase'), send('PUT', settings)),
  previewCardUrl: (id: string) => `/api/showcase/${encodeURIComponent(id)}/card.jpg`,
  savePreviewCard: (id: string, signature: string, jpeg: string) =>
    request<ShowcaseSettings>(projectUrl(id, '/showcase/card'), { ...send('PUT', { signature, jpeg }), background: true }),
  publicProfile: (handle: string) =>
    request<{ profile: PublicProfile }>(`/api/profile/${encodeURIComponent(handle)}`).then((r) => r.profile),

  friends: () => request<FriendsOverview>('/api/friends'),
  searchPeople: (q: string) =>
    request<{ people: PersonSummary[] }>(`/api/friends/search?q=${encodeURIComponent(q)}`).then((r) => r.people),
  sendFriendRequest: (username: string) =>
    request<{ status: 'pending' | 'accepted'; person: PersonSummary }>('/api/friends/requests', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),
  acceptFriendRequest: (id: string) =>
    request<{ ok: true }>(`/api/friends/requests/${encodeURIComponent(id)}/accept`, { method: 'POST' }),
  deleteFriendRequest: (id: string) =>
    request<{ ok: true }>(`/api/friends/requests/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  removeFriend: (userId: string) => request<{ ok: true }>(`/api/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  inviteFriend: (hackathonId: string, friendId: string, role: string) =>
    request<{ hackathon: HackathonView; emailed: boolean }>(hackathonUrl(hackathonId, '/team'), {
      method: 'POST',
      body: JSON.stringify({ friendId, role }),
    }),
  // Anyone by username: a friend gets the invite now, anyone else a friend request first
  inviteByUsername: (hackathonId: string, username: string, role: string) =>
    request<{ hackathon: HackathonView; emailed: boolean; awaitingFriend: boolean }>(hackathonUrl(hackathonId, '/team'), {
      method: 'POST',
      body: JSON.stringify({ username, role }),
    }),
  myTeamInvites: () => request<{ invites: TeamInvite[] }>('/api/invites/mine').then((r) => r.invites),
  acceptTeamInvite: (id: string) =>
    request<{ hackathonId: string; alreadyMember: boolean }>(`/api/invites/by-id/${encodeURIComponent(id)}/accept`, {
      method: 'POST',
    }),
  declineTeamInvite: (id: string) =>
    request<{ ok: true }>(`/api/invites/by-id/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listProjects: (hackathonId?: string) =>
    request<{ projects: ProjectSummary[] }>(
      `/api/projects${hackathonId ? `?hackathonId=${encodeURIComponent(hackathonId)}` : ''}`
    ).then((r) => r.projects),
  getProject: (id: string) => request<{ project: ProjectView }>(projectUrl(id)).then(projectOf),
  // connectRepo: the code link was picked from your connected GitHub, so it is read with your access
  createProject: (details: Partial<ProjectDetails> & { title: string; addTeammates?: boolean; connectRepo?: boolean }) =>
    request<{ project: ProjectView }>('/api/projects', send('POST', details)).then(projectOf),
  updateProject: (id: string, changes: Partial<ProjectDetails> & { connectRepo?: boolean }) =>
    request<{ project: ProjectView }>(projectUrl(id), send('PATCH', changes)).then(projectOf),
  deleteProject: (id: string) => request<{ ok: true }>(projectUrl(id), send('DELETE')),
  addProjectTask: (id: string, task: Partial<TaskFields> & { title: string }) =>
    request<{ project: ProjectView }>(projectUrl(id, '/tasks'), send('POST', task)).then(projectOf),
  /** Moves a card to another column; works offline */
  moveProjectTask: (id: string, taskId: string, column: BoardColumn) =>
    orLater<ProjectView>(
      'project',
      id,
      projectUrl(id, `/tasks/${encodeURIComponent(taskId)}`),
      { column },
      () => request<{ project: ProjectView }>(projectUrl(id, `/tasks/${encodeURIComponent(taskId)}`), send('PATCH', { column })).then(projectOf),
      (p) => {
        void patchMyTasks('project', taskId, { column });
        const completedAt = column === 'done' ? new Date().toISOString() : null;
        return { ...p, tasks: p.tasks.map((t) => (t.id === taskId ? { ...t, column, completedAt } : t)) };
      }
    ),
  updateProjectTask: (id: string, taskId: string, changes: Partial<TaskFields>) =>
    request<{ project: ProjectView }>(projectUrl(id, `/tasks/${encodeURIComponent(taskId)}`), send('PATCH', changes)).then(
      projectOf
    ),
  deleteProjectTask: (id: string, taskId: string) =>
    request<{ project: ProjectView }>(projectUrl(id, `/tasks/${encodeURIComponent(taskId)}`), send('DELETE')).then(projectOf),
  addMilestone: (id: string, milestone: Pick<Milestone, 'title' | 'dueDate'>) =>
    request<{ project: ProjectView }>(projectUrl(id, '/milestones'), send('POST', milestone)).then(projectOf),
  updateMilestone: (id: string, milestoneId: string, changes: Partial<Pick<Milestone, 'title' | 'dueDate' | 'done'>>) =>
    request<{ project: ProjectView }>(
      projectUrl(id, `/milestones/${encodeURIComponent(milestoneId)}`),
      send('PATCH', changes)
    ).then(projectOf),
  deleteMilestone: (id: string, milestoneId: string) =>
    request<{ project: ProjectView }>(projectUrl(id, `/milestones/${encodeURIComponent(milestoneId)}`), send('DELETE')).then(
      projectOf
    ),
  projectCandidates: (id: string) =>
    request<{ people: ProjectCandidate[] }>(projectUrl(id, '/candidates')).then((r) => r.people),
  // A friend or teammate by account id, or anyone by username (strangers get a friend request first)
  inviteCollaborator: (id: string, who: { userId: string } | { username: string }) =>
    request<{ project: ProjectView; awaitingFriend: boolean }>(projectUrl(id, '/members'), send('POST', who)),
  withdrawProjectInvite: (id: string, userId: string) =>
    request<{ project: ProjectView }>(projectUrl(id, `/invites/${encodeURIComponent(userId)}`), send('DELETE')).then(projectOf),
  myProjectInvites: () => request<{ invites: ProjectInvite[] }>('/api/projects/invites/mine').then((r) => r.invites),
  acceptProjectInvite: (id: string) => request<{ project: ProjectView }>(projectUrl(id, '/invite/accept'), send('POST')).then(projectOf),
  declineProjectInvite: (id: string) => request<{ ok: true }>(projectUrl(id, '/invite'), send('DELETE')),
  removeCollaborator: (id: string, userId: string) =>
    request<{ project: ProjectView | null; left: boolean }>(projectUrl(id, `/members/${encodeURIComponent(userId)}`), send('DELETE')),
  syncGitHub: (id: string) =>
    request<{ project: ProjectView; finished?: number }>(projectUrl(id, '/github/sync'), {
      ...send('POST'),
      background: true,
    }),
  gitHubAccess: () => request<GitHubAccess>('/api/github'),
  gitHubRepos: () => request<{ repos: GitHubRepoChoice[] }>('/api/github/repos').then((r) => r.repos),
  gitHubLanguages: (repo: GitHubRepoChoice) =>
    request<{ languages: string[] }>(`/api/github/repos/${repo.id}/languages?name=${encodeURIComponent(repo.fullName)}`).then(
      (r) => r.languages
    ),
  disconnectGitHubRepos: () => request<{ ok: true }>('/api/github', send('DELETE')),
  myProjectTasks: () => request<{ tasks: MyProjectTask[] }>('/api/projects/my-tasks').then((r) => r.tasks),

  getInvite: (token: string) =>
    request<{ hackathonTitle: string; teamName: string; inviterName: string; email: string | null }>(
      `/api/invites/${encodeURIComponent(token)}`
    ),
  acceptInvite: (token: string) =>
    request<{ hackathonId: string; alreadyMember: boolean }>(`/api/invites/${encodeURIComponent(token)}/accept`, {
      method: 'POST',
    }),
};
