/*
 * Who can read what, through the real API on a throwaway database: one person's hackathons, projects, comments,
 * files and team activity stay closed to everyone else. Needs a MongoDB (TEST_MONGODB_URI, default
 * mongodb://127.0.0.1:27017); skipped when none is running. Run with `npm run test:server`.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

// A stand-in GitHub for the test that needs one
const GITHUB_PORT = 20000 + (process.pid % 20000);
const MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
// The server reads its settings once, when first imported: point it at a test database and switch off
// everything that could reach outside services
Object.assign(process.env, {
  MONGODB_URI,
  MONGODB_DB: `hackcrew_test_${process.pid}`,
  SESSION_SECRET: 'server-test-only-secret-not-for-real-use-0123456789',
  EMAIL_TRANSPORT: 'log',
  AUTH_EMAILS: 'own',
  TELEGRAM_BOT_TOKEN: '',
  VAPID_PUBLIC_KEY: '',
  VAPID_PRIVATE_KEY: '',
  FIREBASE_SERVICE_ACCOUNT: '',
  BLOB_READ_WRITE_TOKEN: '',
  SENTRY_DSN: '',
  GITHUB_API_URL: `http://127.0.0.1:${GITHUB_PORT}`,
  GITHUB_TOKEN: '',
  API_RATE_LIMIT_MAX: '100000',
  ADMIN_EMAILS: '',
});

async function mongoUp() {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 1500 });
  try {
    await client.connect();
    return client;
  } catch {
    return null;
  }
}

const client = await mongoUp();

describe('access between accounts', { skip: client ? false : `no MongoDB at ${MONGODB_URI}` }, () => {
  let server: Server;
  let base = '';

  /** A demo account: its cookie, and the ids of its first hackathon, task, project and card */
  async function demo() {
    const res = await fetch(`${base}/api/auth/demo`, { method: 'POST' });
    assert.equal(res.status, 201);
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const call = (path: string, init: RequestInit = {}) =>
      fetch(`${base}${path}`, { ...init, headers: { cookie, 'content-type': 'application/json', ...(init.headers ?? {}) } });
    const { hackathons } = await (await call('/api/hackathons')).json();
    const { projects } = await (await call('/api/projects')).json();
    const { project } = await (await call(`/api/projects/${projects[0].id}`)).json();
    return { call, hackathon: hackathons[0], taskId: hackathons[0].tasks[0].id, project, cardId: project.tasks[0].id };
  }

  let a: Awaited<ReturnType<typeof demo>>;
  let b: Awaited<ReturnType<typeof demo>>;

  before(async () => {
    const { app } = await import('../src/app.ts');
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    a = await demo();
    b = await demo();
  });

  after(async () => {
    server?.close();
    await client!.db(`hackcrew_test_${process.pid}`).dropDatabase();
    await client!.close();
    // The app's own database connection keeps the process alive otherwise
    setTimeout(() => process.exit(0), 100).unref();
  });

  test('signed-out requests are refused', async () => {
    assert.equal((await fetch(`${base}/api/hackathons`)).status, 401);
    assert.equal((await fetch(`${base}/api/projects`)).status, 401);
    assert.equal((await fetch(`${base}/api/comments/hackathon/${a.hackathon.id}/counts`)).status, 401);
  });

  test("another person's hackathon is not found, nor anything on it", async () => {
    const id = a.hackathon.id;
    assert.equal((await b.call(`/api/hackathons/${id}`)).status, 404);
    assert.equal((await b.call(`/api/hackathons/${id}/activity`)).status, 404);
    assert.equal((await b.call(`/api/comments/hackathon/${id}/${a.taskId}`)).status, 404);
    assert.equal((await b.call(`/api/files/list/hackathon/${id}/${a.taskId}`)).status, 404);
    assert.equal((await b.call(`/api/hackathons/${id}/ideas`, { method: 'POST', body: JSON.stringify({ title: 'Sneaky idea' }) })).status, 404);
    const { hackathons } = await (await b.call('/api/hackathons')).json();
    assert.ok(!hackathons.some((h: { id: string }) => h.id === id));
  });

  test("another person's project and its cards are not found", async () => {
    const id = a.project.id;
    assert.equal((await b.call(`/api/projects/${id}`)).status, 404);
    assert.equal((await b.call(`/api/comments/project/${id}/${a.cardId}`)).status, 404);
    assert.equal((await b.call(`/api/comments/project/${id}/${a.cardId}`, { method: 'POST', body: JSON.stringify({ text: 'hi' }) })).status, 404);
    assert.equal((await b.call(`/api/projects/${id}`, { method: 'DELETE' })).status, 404);
  });

  test('comments are seen by the team, and only their author can delete them', async () => {
    const path = `/api/comments/hackathon/${a.hackathon.id}/${a.taskId}`;
    const made = await a.call(path, { method: 'POST', body: JSON.stringify({ text: 'Looks good' }) });
    assert.equal(made.status, 201);
    const { comment } = await made.json();
    assert.equal((await b.call(`/api/comments/${comment.id}`, { method: 'DELETE' })).status, 404);
    const { comments } = await (await a.call(path)).json();
    assert.deepEqual(comments.map((c: { text: string }) => c.text), ['Looks good']);
  });

  test('demo accounts have no public profile, no listings, no uploads and no admin page', async () => {
    assert.equal((await b.call(`/api/events/from-hackathon/${b.hackathon.id}`, { method: 'POST' })).status, 403);
    assert.equal((await b.call('/api/files', { method: 'POST', body: '{}' })).status, 400);
    assert.equal((await b.call('/api/admin/overview')).status, 404);
    const me = await (await b.call('/api/profile/me')).json();
    assert.equal(me.profile.canBePublic, false);
  });

  test('chat, expenses and the project page stay with the team', async () => {
    const chat = `/api/chat/hackathon/${a.hackathon.id}`;
    const say = (who: typeof a, text: string) => who.call(chat, { method: 'POST', body: JSON.stringify({ text }) });
    assert.equal((await b.call(chat)).status, 404);
    assert.equal((await say(b, 'hello')).status, 404);
    const sent = await say(a, 'Ship it');
    assert.equal(sent.status, 201);
    const { message } = await sent.json();
    assert.equal((await b.call(`${chat}/${message.id}`, { method: 'DELETE' })).status, 404);
    // Changes since a time include edits and deletions, and a deleted message keeps no text
    const first = await (await a.call(chat)).json();
    assert.equal((await a.call(`${chat}/${message.id}`, { method: 'DELETE' })).status, 200);
    const later = await (await a.call(`${chat}?since=${encodeURIComponent(first.next)}`)).json();
    assert.deepEqual(later.messages.map((m: { text: string; deleted: boolean }) => [m.text, m.deleted]), [['', true]]);

    const expense = { title: 'x', amount: 100, paidBy: a.hackathon.operatives[0].id, splitAmong: [a.hackathon.operatives[0].id], currency: 'INR' };
    assert.equal((await b.call(`/api/hackathons/${a.hackathon.id}/expenses`, { method: 'POST', body: JSON.stringify(expense) })).status, 404);
    assert.equal((await a.call(`/api/hackathons/${a.hackathon.id}/expenses`, { method: 'POST', body: JSON.stringify({ ...expense, paidBy: 'stranger' }) })).status, 400);
    assert.equal((await b.call(`/api/projects/${a.project.id}/showcase`, { method: 'PUT', body: JSON.stringify({ on: true }) })).status, 404);
    assert.equal((await fetch(`${base}/api/showcase/${a.project.id}`)).status, 404);
  });

  test('twenty chat messages a minute, then a pause', async () => {
    const send = () => b.call(`/api/chat/project/${b.project.id}`, { method: 'POST', body: JSON.stringify({ text: 'spam' }) });
    const codes = [];
    for (let i = 0; i < 21; i++) codes.push((await send()).status);
    assert.deepEqual([codes.filter((c) => c === 201).length, codes[20]], [20, 429]);
  });

  test('followers are reminded once per date, however often it runs', async () => {
    const { collections } = await import('../src/db.ts');
    const { sendEventReminders } = await import('../src/event-reminders.ts');
    const { ObjectId } = await import('mongodb');
    const { events } = await collections();
    const _id = new ObjectId();
    const day = 24 * 60 * 60 * 1000;
    const at = (d: number) => new Date(Date.now() + d * day).toISOString();
    await events.insertOne({
      _id, title: 'Soon', domain: 'AI', mode: null, websiteLink: 'https://example.com', kickoffDate: at(5), registrationDeadline: at(2.5),
      submissionDeadline: at(9), finalPresentationDate: null, listedBy: new ObjectId(), hackathonId: new ObjectId(), addedBy: [],
      followers: [{ userId: new ObjectId(), sent: [] }], createdAt: new Date(), updatedAt: new Date(),
    });
    const keys = async () => (await events.findOne({ _id }))!.followers![0].sent.length;
    await sendEventReminders();
    assert.equal(await keys(), 1);
    await sendEventReminders();
    assert.equal(await keys(), 1);
    await sendEventReminders(new Date(Date.now() + 2 * day));
    assert.equal(await keys(), 2);
  });

  test('deleting an account takes its comments, chat and expenses with it', async () => {
    const c = await demo();
    await c.call(`/api/comments/hackathon/${c.hackathon.id}/${c.taskId}`, { method: 'POST', body: JSON.stringify({ text: 'bye' }) });
    await c.call(`/api/chat/hackathon/${c.hackathon.id}`, { method: 'POST', body: JSON.stringify({ text: 'bye' }) });
    const { ObjectId } = await import('mongodb');
    const db = client!.db(process.env.MONGODB_DB);
    const parentId = new ObjectId(c.hackathon.id as string);
    const count = async () => (await db.collection('comments').countDocuments({ parentId })) + (await db.collection('chat_messages').countDocuments({ parentId }));
    assert.equal(await count(), 2);
    assert.equal((await c.call('/api/auth/me', { method: 'DELETE', body: JSON.stringify({ confirmEmail: 'delete' }) })).status, 200);
    assert.equal(await count(), 0);
  });

  test('resetting the password shuts out whoever registered the address first', async () => {
    const { linkOAuthToUser, signInWithOAuthProfile } = await import('../src/oauth-account.ts');
    const { issueToken } = await import('../src/tokens.ts');
    const { ObjectId } = await import('mongodb');
    const db = client!.db(process.env.MONGODB_DB);
    const json = (path: string, body: object, cookie = '') =>
      fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    /** An account on someone else's address, with every other way in and out set up */
    const squat = async (email: string, githubId: string) => {
      const made = await json('/api/auth/signup', { name: 'Eve', email, password: 'attacker-pass' });
      const cookie = made.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      const id = new ObjectId((await made.json()).user.id as string);
      await linkOAuthToUser('github', id, { id: githubId, email: 'eve@example.test' });
      const calendar = (await (await json('/api/calendar/feed', {}, cookie)).json()).url as string;
      await db.collection('push_devices').insertOne({ userId: id, kind: 'telegram', key: `telegram:${githubId}`, label: 'Eve', createdAt: new Date() });
      return { id, cookie, calendar: `${base}${new URL(calendar).pathname}` };
    };
    const shutOut = async (s: Awaited<ReturnType<typeof squat>>) => {
      assert.equal(await db.collection('push_devices').countDocuments({ userId: s.id }), 0);
      assert.equal((await fetch(s.calendar)).status, 404);
      assert.equal((await fetch(`${base}/api/auth/me`, { headers: { cookie: s.cookie } })).status, 401);
    };

    const reset = await squat('victim@example.test', '666');
    const token = await issueToken(reset.id, 'reset_password', 60_000);
    assert.equal((await json('/api/auth/reset-password', { token, newPassword: 'the-owners-pass' })).status, 200);
    await shutOut(reset);
    const eve = await signInWithOAuthProfile('github', { id: '666', email: 'eve@example.test' });
    assert.ok('user' in eve && !eve.user._id.equals(reset.id));

    // The same when the owner arrives with Google instead
    const google = await squat('victim2@example.test', '667');
    const owner = await signInWithOAuthProfile('google', { id: 'g1', email: 'victim2@example.test', name: 'Vic' });
    assert.ok('user' in owner && owner.user._id.equals(google.id) && !owner.user.githubId);
    await shutOut(google);

    // An owner who had confirmed the address keeps what they connected
    const own = await squat('own@example.test', '668');
    await db.collection('users').updateOne({ _id: own.id }, { $set: { emailVerified: true } });
    const again = await issueToken(own.id, 'reset_password', 60_000);
    assert.equal((await json('/api/auth/reset-password', { token: again, newPassword: 'a-new-password' })).status, 200);
    assert.equal((await fetch(own.calendar)).status, 200);
  });

  test('only commits newer than the last good read move cards, and a reopened card stays open', async () => {
    const { createServer } = await import('node:http');
    const { ObjectId } = await import('mongodb');
    const { projects } = await (await import('../src/db.ts')).collections();
    const _id = new ObjectId(b.project.id as string);
    let up = false;
    let commits: object[] = [];
    let pulls: object[] = [];
    // No GitHub account on the commit, as when its email is unknown to GitHub
    const commit = (sha: string, message: string) => ({ sha, html_url: '', commit: { message, author: { name: 'n', date: new Date().toISOString() } }, author: null });
    const github = createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (!up) res.statusCode = 500;
      res.end(JSON.stringify(req.url!.includes('/commits') ? commits : req.url!.includes('/pulls') ? pulls : { private: false, default_branch: 'main' }));
    });
    await new Promise<void>((r) => github.listen(GITHUB_PORT, '127.0.0.1', () => r()));
    try {
      await projects.updateOne({ _id }, { $set: { 'links.repoUrl': 'https://github.com/team/app' }, $unset: { github: '' } });
      const sync = async () => {
        await projects.updateOne({ _id, github: { $exists: true } }, { $set: { 'github.syncedAt': null } });
        return (await (await b.call(`/api/projects/${b.project.id}/github/sync`, { method: 'POST' })).json()).project;
      };
      const column = (p: { tasks: { id: string; column: string }[] }, id: string) => p.tasks.find((t) => t.id === id)!.column;
      const [one, two, three] = b.project.tasks.filter((t: { column: string }) => t.column !== 'done');
      const move = (id: string, change: object) => b.call(`/api/projects/${b.project.id}/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(change) });

      // The first read fails; when it works, history must not count as news
      commits = [commit('old', `done C-${one.number}`)];
      await sync();
      up = true;
      assert.notEqual(column(await sync(), one.id), 'done');
      commits = [commit('new', `done C-${two.number}`), ...commits];
      assert.equal(column(await sync(), two.id), 'done');
      await move(two.id, { column: 'todo' });
      assert.equal(column(await sync(), two.id), 'todo');

      // The same for a merged pull request
      const pull = (state: string, merged_at: string | null) => ({ number: 7, title: 'x', state, merged_at, updated_at: new Date().toISOString(), html_url: '', user: null });
      pulls = [pull('open', null)];
      await sync();
      await move(three.id, { pullRequest: 7 });
      pulls = [pull('closed', new Date().toISOString())];
      assert.equal(column(await sync(), three.id), 'done');
      await move(three.id, { column: 'todo' });
      assert.equal(column(await sync(), three.id), 'todo');
    } finally {
      github.close();
    }
  });

  test('deleted cards and tasks take their comments along; the lead opening an invite does not use it up', async () => {
    const { ObjectId } = await import('mongodb');
    const db = client!.db(process.env.MONGODB_DB);
    const say = (path: string) => b.call(path, { method: 'POST', body: JSON.stringify({ text: 'x' }) });
    // Sample ids are the same in every demo account, so only this one's count
    const mine = { $in: [new ObjectId(b.project.id as string), new ObjectId(b.hackathon.id as string)] };
    const left = (itemId: string) => db.collection('comments').countDocuments({ itemId, parentId: mine });
    await say(`/api/comments/project/${b.project.id}/${b.cardId}`);
    assert.equal(await left(b.cardId), 1);
    assert.equal((await b.call(`/api/projects/${b.project.id}/tasks/${b.cardId}`, { method: 'DELETE' })).status, 200);
    assert.equal(await left(b.cardId), 0);
    await say(`/api/comments/hackathon/${b.hackathon.id}/${b.taskId}`);
    const h = (await (await b.call(`/api/hackathons/${b.hackathon.id}`)).json()).hackathon;
    const put = await b.call(`/api/hackathons/${h.id}`, { method: 'PUT', body: JSON.stringify({ ...h, tasks: h.tasks.filter((t: { id: string }) => t.id !== b.taskId) }) });
    assert.equal(put.status, 200);
    assert.equal(await left(b.taskId), 0);

    // Hackathons imported into a demo go when it does
    const { hackathons } = await (await b.call('/api/hackathons/import', { method: 'POST', body: JSON.stringify({ hackathons: [h] }) })).json();
    assert.ok((await db.collection('hackathons').findOne({ _id: new ObjectId(hackathons[0].id as string) }))!.expiresAt);

    const { hashToken } = await import('../src/tokens.ts');
    const lead = new ObjectId();
    const hackathonId = new ObjectId();
    const made = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Lead', email: 'lead@example.test', password: 'password-1' }) });
    const cookie = made.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const ownerId = new ObjectId((await made.json()).user.id as string);
    await db.collection('hackathons').insertOne({ _id: hackathonId, ownerId, memberIds: [], title: 'T', teamName: 'Team', operatives: [{ id: 'op-1', name: 'F' }], tasks: [], version: 0 });
    await db.collection('invites').insertOne({ _id: lead, hackathonId, operativeId: 'op-1', email: 'friend@example.test', invitedBy: ownerId, tokenHash: hashToken('invite-token'), createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
    assert.equal((await fetch(`${base}/api/invites/invite-token/accept`, { method: 'POST', headers: { cookie } })).status, 200);
    assert.equal((await fetch(`${base}/api/invites/invite-token`)).status, 200);
  });

  test('a calendar link with an unknown secret opens nothing', async () => {
    assert.equal((await fetch(`${base}/api/calendar/${'x'.repeat(43)}.ics`)).status, 404);
  });
});
