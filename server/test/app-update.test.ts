/*
 * The "Notify older apps" button: only an admin can press it, it reaches only phones whose Android app is not the
 * published version, and nobody is told twice. A stand-in Google answers instead of Firebase. Needs a MongoDB, like
 * access.test.ts.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { MongoClient, ObjectId } from 'mongodb';
import published from '../../client/public/download/hackcrew.json' with { type: 'json' };

const MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
const DB = `hackcrew_test_app_${process.pid}`;
const client = await new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 1500 }).connect().catch(() => null);

describe('notifying older apps', { skip: client ? false : `no MongoDB at ${MONGODB_URI}` }, () => {
  const db = client!?.db(DB);
  const told: { token: string; url: string }[] = [];
  let google: Server;
  let server: Server;
  let base = '';
  const port = (s: Server) => (s.address() as AddressInfo).port;
  const phone = (name: string) => `${name}-token-long-enough-to-be-real`;

  async function account(email: string, admin: boolean) {
    const res = await fetch(`${base}/api/auth/demo`, { method: 'POST' });
    assert.equal(res.status, 201);
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const call = (path: string, method = 'GET', body?: unknown) =>
      fetch(`${base}${path}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (admin) {
      // Admins are verified accounts, which demo ones never are
      const user = await db.collection('users').find().sort({ _id: -1 }).limit(1).next();
      await db.collection('users').updateOne({ _id: user!._id }, { $set: { email, emailVerified: true }, $unset: { isDemo: '' } });
    }
    return call;
  }

  let admin: Awaited<ReturnType<typeof account>>;
  let other: Awaited<ReturnType<typeof account>>;

  before(async () => {
    google = createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (req.url === '/token') return res.end(JSON.stringify({ access_token: 'test', expires_in: 3600 }));
        const { message } = JSON.parse(body);
        // This phone uninstalled the app
        if (message.token === phone('gone')) {
          res.statusCode = 404;
          return res.end('{"error":{"status":"UNREGISTERED"}}');
        }
        told.push({ token: message.token, url: message.data.url });
        res.end('{"name":"ok"}');
      });
    }).listen(0, '127.0.0.1');
    await new Promise((r) => google.once('listening', r));
    const at = `http://127.0.0.1:${port(google)}`;
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
    Object.assign(process.env, {
      MONGODB_URI,
      MONGODB_DB: DB,
      SESSION_SECRET: 'server-test-only-secret-not-for-real-use-0123456789',
      EMAIL_TRANSPORT: 'log',
      AUTH_EMAILS: 'own',
      TELEGRAM_BOT_TOKEN: '',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      BLOB_READ_WRITE_TOKEN: '',
      SENTRY_DSN: '',
      ADMIN_EMAILS: 'boss@example.test',
      FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'test', client_email: 'x@example.test', private_key: privateKey }),
      FCM_API_URL: at,
      GOOGLE_TOKEN_URL: `${at}/token`,
    });
    const { app } = await import('../src/app.ts');
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${port(server)}`;
    admin = await account('boss@example.test', true);
    other = await account('', false);
  });

  after(async () => {
    server?.close();
    google?.close();
    await db.dropDatabase();
    await client!.close();
    // The app's own database connection keeps the process alive otherwise
    setTimeout(() => process.exit(0), 100).unref();
  });

  test('reaches old phones once, and leaves the rest alone', async () => {
    const add = (name: string, appVersion?: string) => other('/api/push/devices', 'POST', { kind: 'fcm', token: phone(name), appVersion });
    assert.equal((await add('unknown')).status, 201);
    assert.equal((await add('old', '1.2')).status, 201);
    assert.equal((await add('current', published.version)).status, 201);
    assert.equal((await add('gone', '1.0')).status, 201);
    assert.equal((await add('bad', 'one point two')).status, 400);
    await db.collection('push_devices').insertOne({ _id: new ObjectId(), userId: new ObjectId(), kind: 'web', key: 'https://browser.invalid', label: 'Chrome' });

    assert.equal((await other('/api/admin/app-update')).status, 404);
    assert.equal((await other('/api/admin/app-update', 'POST')).status, 404);
    assert.equal(told.length, 0);

    const before = await (await admin('/api/admin/app-update')).json();
    assert.deepEqual(before, { version: published.version, ready: true, waiting: 3, notified: 0 });

    const after = await (await admin('/api/admin/app-update', 'POST')).json();
    assert.deepEqual(after, { version: published.version, ready: true, waiting: 0, notified: 2, sent: 2 });
    assert.deepEqual(told.map((t) => t.token).sort(), [phone('old'), phone('unknown')].sort());
    assert.ok(told.every((t) => t.url === '/dashboard?update=app'));

    // Again: nobody is left
    assert.equal((await (await admin('/api/admin/app-update', 'POST')).json()).sent, 0);
    assert.equal(told.length, 2);

    // Signing in again without a version keeps the one already known
    await add('current');
    assert.equal((await (await admin('/api/admin/app-update')).json()).waiting, 0);
  });
});
