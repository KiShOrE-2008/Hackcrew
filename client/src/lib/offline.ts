/*
 * Working without a connection. The last copy of your hackathons, projects and tasks is kept on this device (in
 * IndexedDB) and shown when the server cannot be reached. Ticking a task and moving a card also work: they are
 * kept in a queue and sent, in order, once there is a connection. Everything else needs the server.
 *
 * It all belongs to one account: signing out, or another account signing in, erases it. If the device refuses
 * storage (a private window), the app simply behaves as it did without this.
 */
const DB = 'hackcrew-offline';
const ANSWERS = 'answers';
const QUEUE = 'queue';
// What is worth having offline: the account, the lists, and each hackathon and project opened
const KEPT = /^\/api\/(auth\/me|(hackathons|projects)(\/(my-tasks|[a-f0-9]{24}))?)$/;
export const ME_URL = '/api/auth/me';

export interface QueuedChange {
  id?: number;
  userId: string;
  url: string;
  method: 'PATCH';
  body: string;
}
interface Saved {
  body: unknown;
  savedAt: number;
}

let opened: Promise<IDBDatabase> | null = null;
function open() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(ANSWERS);
      req.result.createObjectStore(QUEUE, { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opened;
}

/** One read or write; resolves once a write is really stored */
async function run<T>(store: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const isKept = (url: string) => KEPT.test(url);
export async function readSaved(url: string): Promise<Saved | undefined> {
  try {
    const saved = await run<Saved | undefined>(ANSWERS, 'readonly', (s) => s.get(url));
    const id = url.match(/^\/api\/hackathons\/([a-f0-9]{24})$/)?.[1];
    if (saved || !id) return saved;
    // A hackathon that was never opened is still in the saved list, in full
    const list = await run<Saved | undefined>(ANSWERS, 'readonly', (s) => s.get('/api/hackathons'));
    const hackathon = (list?.body as { hackathons?: WithId[] } | undefined)?.hackathons?.find((h) => h.id === id);
    return hackathon && { body: { hackathon }, savedAt: list!.savedAt };
  } catch {
    return undefined;
  }
}
const write = (url: string, body: unknown) => run(ANSWERS, 'readwrite', (s) => s.put({ body, savedAt: Date.now() } satisfies Saved, url));

type WithId = { id: string };
const userIdOf = (body: unknown) => (body as { user?: WithId } | undefined)?.user?.id;

/** Keeps an answer for offline use. Another account's data is erased first */
export async function save(url: string, body: unknown) {
  try {
    if (url === ME_URL) {
      const before = userIdOf((await readSaved(ME_URL))?.body);
      if (before && before !== userIdOf(body)) await eraseOffline();
    }
    await write(url, body);
  } catch {
    // No storage on this device
  }
}

/** Puts a changed hackathon or project into the saved copies, both its own and the hackathon list's */
export async function saveChanged(kind: 'hackathon' | 'project', item: WithId) {
  try {
    await write(`/api/${kind}s/${item.id}`, { [kind]: item });
    if (kind === 'project') return;
    const list = await readSaved('/api/hackathons');
    const hackathons = (list?.body as { hackathons?: WithId[] } | undefined)?.hackathons;
    if (hackathons) await write('/api/hackathons', { hackathons: hackathons.map((h) => (h.id === item.id ? item : h)) });
  } catch {
    // No storage on this device
  }
}

/** Changes one entry of a saved "my tasks" list */
export async function patchMyTasks(kind: 'hackathon' | 'project', taskId: string, change: object) {
  const url = `/api/${kind}s/my-tasks`;
  const saved = await readSaved(url);
  const tasks = (saved?.body as { tasks?: WithId[] } | undefined)?.tasks;
  if (tasks) await write(url, { tasks: tasks.map((t) => (t.id === taskId ? { ...t, ...change } : t)) }).catch(() => undefined);
}

// Counts erasures, so an answer asked for before one is not saved after it
let erased = 0;
export const eraseCount = () => erased;

export async function eraseOffline() {
  erased++;
  await Promise.all([run(ANSWERS, 'readwrite', (s) => s.clear()), run(QUEUE, 'readwrite', (s) => s.clear())]).catch(() => undefined);
  announce();
}
/** The saved copies only: a session that ended keeps its unsent changes for when the person signs back in */
export const eraseSaved = () => (erased++, run(ANSWERS, 'readwrite', (s) => s.clear()).catch(() => undefined));

// --- The queue ------------------------------------------------------------------------------------------------

const announce = () => window.dispatchEvent(new Event('offline-queue-changed'));
const queued = () => run<QueuedChange[]>(QUEUE, 'readonly', (s) => s.getAll()).catch(() => [] as QueuedChange[]);
export const countQueued = async () => (await queued()).length;

/** Keeps a change to send later. A newer change to the same task or card replaces the one waiting */
export async function queueChange(url: string, body: object) {
  const userId = userIdOf((await readSaved(ME_URL))?.body);
  if (!userId) throw new Error('No saved account');
  for (const c of await queued()) if (c.url === url) await run(QUEUE, 'readwrite', (s) => s.delete(c.id!));
  await run(QUEUE, 'readwrite', (s) => s.add({ userId, url, method: 'PATCH', body: JSON.stringify(body) } satisfies QueuedChange));
  announce();
}

let sending: Promise<void> | null = null;

/**
 * Sends the waiting changes, oldest first. Stops at the first sign of trouble with the connection or the server and
 * keeps the rest. A change the server refuses (the task was deleted, or you left the team) is dropped and reported
 */
export function sendQueued(): Promise<void> {
  sending ??= (async () => {
    const waiting = await queued();
    if (!waiting.length) return;
    let sent = 0;
    let refused = 0;
    try {
      const me = await fetch(ME_URL);
      if (!me.ok) return;
      const userId = userIdOf(await me.json());
      for (const c of waiting) {
        if (c.userId === userId) {
          const res = await fetch(c.url, { method: c.method, body: c.body, headers: { 'Content-Type': 'application/json' } });
          if (res.status === 401 || res.status === 409 || res.status === 429 || res.status >= 500) break;
          if (res.ok) sent++;
          else refused++;
        }
        await run(QUEUE, 'readwrite', (s) => s.delete(c.id!));
      }
    } catch {
      // Still offline; tried again later
    } finally {
      announce();
      if (sent || refused) window.dispatchEvent(new CustomEvent('offline-synced', { detail: { sent, refused } }));
    }
  })()
    .catch(() => undefined)
    .finally(() => {
      sending = null;
    });
  return sending;
}

/** Tries again when the connection returns, when the app comes back into view, and every half minute */
export function startOfflineSync() {
  if (typeof indexedDB === 'undefined') return;
  const retry = () => navigator.onLine !== false && void sendQueued();
  retry();
  window.addEventListener('online', retry);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && retry());
  setInterval(retry, 30_000);
}

/**
 * Downloads the main pages' code ahead of time, so they open offline even if they were never visited. Code loaded
 * before the service worker took over is asked for again, which puts it in the worker's cache
 */
export async function saveAppCode(loadPages: () => Promise<unknown>) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.ready;
    await loadPages();
    const assets = performance.getEntriesByType('resource').map((r) => r.name);
    const own = [...new Set(assets)].filter((u) => u.startsWith(`${window.location.origin}/assets/`));
    for (const url of own) if (!(await caches.match(url))) await fetch(url);
  } catch {
    // Saved on a later visit
  }
}
