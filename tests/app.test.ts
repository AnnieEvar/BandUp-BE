import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { SignJWT } from 'jose';

process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test';
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'access-token-test-secret-longer-than-32-characters';
process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

const trustedOrigin = 'http://localhost:3000';

const [{ app }, { prisma }, { ipLimit }] = await Promise.all([
  import('../src/app.js'),
  import('../src/prisma.js'),
  import('../src/modules/auth/entry-points/api/rate-limit.middleware.js'),
]);

test('GET / returns the API status', async () => {
  const response = await request(app).get('/');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    message: 'BandUp API is running',
  });
});

test('CSRF protection accepts safe methods and only trusted origins', async () => {
  const anonymous = await request(app).get('/api/v1/users/me');
  assert.equal(anonymous.status, 401);
  assert.deepEqual(anonymous.body, {
    error: { code: 'UNAUTHENTICATED', message: 'Access token is missing', details: [] },
  });

  const missingOrigin = await request(app).post('/api/v1/auth/logout');
  assert.equal(missingOrigin.status, 403);
  assert.deepEqual(missingOrigin.body, {
    error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Request origin is not allowed', details: [] },
  });

  const untrustedOrigin = await request(app)
    .post('/api/v1/auth/logout')
    .set('Origin', 'https://attacker.example');
  assert.equal(untrustedOrigin.status, 403);

  const trusted = await request(app)
    .post('/api/v1/auth/logout')
    .set('Origin', trustedOrigin);
  assert.equal(trusted.status, 200);
});

test('CORS lets only trusted origins read responses, with cookies', async () => {
  const trusted = await request(app).get('/api/v1/users/me').set('Origin', trustedOrigin);
  assert.equal(trusted.headers['access-control-allow-origin'], trustedOrigin);
  assert.equal(trusted.headers['access-control-allow-credentials'], 'true');

  const untrusted = await request(app).get('/api/v1/users/me').set('Origin', 'https://attacker.example');
  assert.equal(untrusted.headers['access-control-allow-origin'], undefined);

  const preflight = await request(app)
    .options('/api/v1/auth/login')
    .set('Origin', trustedOrigin)
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type');
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], trustedOrigin);
});

test('Invalid TRUST_PROXY or COOKIE_SAME_SITE stops the server from starting', () => {
  const loadEnv = (extra: Record<string, string>) => spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', "await import('./src/config/env.ts')"],
    { env: { ...process.env, TRUST_PROXY: '0', COOKIE_SAME_SITE: 'lax', ...extra }, encoding: 'utf8' },
  );

  assert.equal(loadEnv({}).status, 0);
  assert.equal(loadEnv({ TRUST_PROXY: '1', COOKIE_SAME_SITE: 'none' }).status, 0);

  const badProxy = loadEnv({ TRUST_PROXY: '-1' });
  assert.notEqual(badProxy.status, 0);
  assert.match(badProxy.stderr, /TRUST_PROXY must be/);

  const badSameSite = loadEnv({ COOKIE_SAME_SITE: 'strict' });
  assert.notEqual(badSameSite.status, 0);
  assert.match(badSameSite.stderr, /COOKIE_SAME_SITE must be/);
});

// Admin question bank endpoints are covered by tests/question-bank.test.ts
// against a real database (TEST_DATABASE_URL).

test('Email settings are checked when the server starts', () => {
  const noMail = { GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', GOOGLE_REFRESH_TOKEN: '', MAIL_FROM_EMAIL: '', MAIL_FROM_NAME: '', APP_URL: '' };
  const production = {
    NODE_ENV: 'production', TRUSTED_ORIGINS: 'https://bandup.example',
    R2_ACCOUNT_ID: 'x', R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x', R2_PUBLIC_BUCKET: 'x', R2_PUBLIC_URL: 'https://files.example',
  };
  const mail = {
    GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_REFRESH_TOKEN: 'token',
    MAIL_FROM_EMAIL: 'bandup@example.com', APP_URL: 'https://bandup.example',
  };
  const loadEnv = (extra: Record<string, string>) => spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', "await import('./src/config/env.ts')"],
    { env: { ...process.env, ...noMail, ...extra }, encoding: 'utf8' },
  );

  assert.equal(loadEnv({}).status, 0, 'development works without email settings');
  assert.equal(loadEnv({ ...production, ...mail }).status, 0);

  const missing = loadEnv(production);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Missing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, MAIL_FROM_EMAIL, APP_URL/);

  const halfConfigured = loadEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' });
  assert.notEqual(halfConfigured.status, 0);
  assert.match(halfConfigured.stderr, /Missing GOOGLE_REFRESH_TOKEN, MAIL_FROM_EMAIL/);

  const appUrlWithPath = loadEnv({ APP_URL: 'https://bandup.example/app/' });
  assert.match(appUrlWithPath.stderr, /APP_URL must be an origin/);
});

test('Malformed JSON returns 400 INVALID_JSON', async () => {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', trustedOrigin)
    .set('Content-Type', 'application/json')
    .send('{"email":"a@b.c"');

  assert.equal(response.status, 400);
  assert.deepEqual(response.body, {
    error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON', details: [] },
  });
});

test('An IP limiter answers 429 RATE_LIMITED once the limit is used up', async () => {
  const limited = express();
  limited.get('/ping', ipLimit(2), (_req, res) => {
    res.json({ ok: true });
  });

  assert.equal((await request(limited).get('/ping')).status, 200);
  assert.equal((await request(limited).get('/ping')).status, 200);
  const blocked = await request(limited).get('/ping');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'RATE_LIMITED');
});

test('Refresh has its own counter, so many refreshes do not block login', async () => {
  for (let index = 0; index < 51; index++) {
    const refresh = await request(app).post('/api/v1/auth/refresh').set('Origin', trustedOrigin);
    assert.equal(refresh.status, 401);
  }

  // An empty body fails validation before any database work: 400, not 429.
  const login = await request(app).post('/api/v1/auth/login').set('Origin', trustedOrigin).send({});
  assert.equal(login.status, 400);
});

test('Admin routes require an active account with a current ADMIN role', async (t) => {
  const { createAccessToken } = await import('../src/modules/auth/domain/token.service.js');
  const user = {
    id: '54adc550-713a-4f80-8ab7-c394a2a8ac65',
    email: 'admin@example.com',
    role: 'ADMIN',
    status: 'ACTIVE',
    deletedAt: null as Date | null,
    displayName: null,
    avatarUrl: null,
    teacherVerifiedAt: null,
    teacherApplications: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  let userExists = true;
  let databaseFails = false;

  const originalFindUnique = prisma.user.findUnique;
  (prisma.user as any).findUnique = async ({ where, select }: any) => {
    if (databaseFails) throw new Error('Database unavailable');
    if (!userExists || where.id !== user.id) return null;
    return Object.fromEntries(Object.keys(select).map((key) => [key, (user as any)[key]]));
  };
  t.after(() => { prisma.user.findUnique = originalFindUnique; });

  // Mount a test-only handler after the real app's admin guard.
  const protectedApp = express();
  protectedApp.use(app);
  // This route exists only in the test, so it skips the docs check by not using res.json.
  protectedApp.all('/api/v1/admin/authorization-test', (_req, res) => {
    res.type('json').send(JSON.stringify({ userId: res.locals.authUserId }));
  });

  const adminToken = await createAccessToken(user.id);
  const adminCookie = `bandup_access=${adminToken}`;
  const endpoint = '/api/v1/admin/authorization-test';

  await t.test('rejects missing, malformed and expired access tokens', async () => {
    assert.equal((await request(protectedApp).get(endpoint)).status, 401);
    assert.equal((await request(protectedApp).get(endpoint)
      .set('Cookie', 'bandup_access=invalid')).status, 401);

    const expiredToken = await new SignJWT({ tokenType: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer(process.env.JWT_ISSUER ?? 'bandup-api')
      .setAudience(process.env.JWT_AUDIENCE ?? 'bandup-web')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
      .sign(new TextEncoder().encode(process.env.JWT_ACCESS_SECRET));
    assert.equal((await request(protectedApp).get(endpoint)
      .set('Cookie', `bandup_access=${expiredToken}`)).status, 401);
  });

  await t.test('allows ADMIN requests and blocks them after the database role changes', async () => {
    const response = await request(protectedApp).get(endpoint).set('Cookie', adminCookie);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { userId: user.id });
    assert.equal((await request(protectedApp).post(endpoint)
      .set('Origin', trustedOrigin).set('Cookie', adminCookie)).status, 200);

    for (const role of ['STUDENT', 'TEACHER']) {
      user.role = role;
      const denied = await request(protectedApp).post(endpoint)
        .set('Origin', trustedOrigin).set('Cookie', adminCookie);
      assert.equal(denied.status, 403);
      assert.deepEqual(denied.body, {
        error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action', details: [] },
      });
    }
    user.role = 'ADMIN';
  });

  await t.test('uses the current database role instead of a token role claim', async () => {
    const identityOnlyToken = await createAccessToken(user.id);
    const response = await request(protectedApp).get(endpoint)
      .set('Cookie', `bandup_access=${identityOnlyToken}`);
    assert.equal(response.status, 200);
  });

  await t.test('rejects inactive, deleted and missing accounts', async () => {
    user.status = 'DEACTIVATED';
    assert.equal((await request(protectedApp).get(endpoint).set('Cookie', adminCookie)).status, 401);
    user.status = 'ACTIVE';

    user.deletedAt = new Date();
    assert.equal((await request(protectedApp).get(endpoint).set('Cookie', adminCookie)).status, 401);
    user.deletedAt = null;

    userExists = false;
    assert.equal((await request(protectedApp).get(endpoint).set('Cookie', adminCookie)).status, 401);
    userExists = true;
  });

  await t.test('does not run the protected handler when the database fails', async () => {
    databaseFails = true;
    t.mock.method(console, 'error', () => {});
    const response = await request(protectedApp).post(endpoint)
      .set('Origin', trustedOrigin).set('Cookie', adminCookie);
    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      error: { code: 'INTERNAL_ERROR', message: 'An internal server error occurred', details: [] },
    });
  });
});
