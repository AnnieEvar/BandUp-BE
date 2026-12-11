import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import * as argon2 from 'argon2';
import { decodeJwt, SignJWT } from 'jose';

process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test';
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'access-token-test-secret-longer-than-32-characters';
process.env.JWT_REFRESH_SECRET = 'refresh-token-test-secret-longer-than-32-characters';
process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

const trustedOrigin = 'http://localhost:3000';

const [{ app }, { prisma }, { Prisma }] = await Promise.all([
  import('../src/app.js'),
  import('../src/prisma.js'),
  import('../src/generated/prisma/client.js'),
]);

function getSetCookies(headers: Record<string, string | string[] | undefined>): string[] {
  const value = headers['set-cookie'];
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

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

test('Register an active account, log in immediately, refresh and log out', async (t) => {
  const users = new Map<string, any>();

  // Prisma's user delegate is a proxy; save and restore its methods for this test.
  const replaceMethod = (name: string, implementation: any) => {
    const original = (prisma.user as any)[name];
    (prisma.user as any)[name] = implementation;
    t.after(() => { (prisma.user as any)[name] = original; });
  };

  replaceMethod('findUnique', async ({ where, select }: any) => {
    const user = [...users.values()].find((value) => where.email ? value.email === where.email : value.id === where.id);
    return user ? Object.fromEntries(Object.keys(select).map((key) => [key, user[key]])) : null;
  });
  replaceMethod('create', async ({ data, select }: any) => {
    if (users.has(data.email)) {
      throw new Prisma.PrismaClientKnownRequestError('Email already exists', {
        code: 'P2002',
        clientVersion: 'test',
      });
    }

    const user = {
      ...data, id: randomUUID(), role: 'STUDENT',
      displayName: null, avatarUrl: null, createdAt: new Date(), updatedAt: new Date(),
      deletedAt: null,
    };
    users.set(user.email, user);
    return Object.fromEntries(Object.keys(select).map((key) => [key, user[key]]));
  });

  const credentials = { email: 'student@example.com', password: 'a-test-password' };
  const authPost = (path: string) => request(app).post(path).set('Origin', trustedOrigin);
  const register = (body: object) => authPost('/api/v1/auth/register').send(body);

  assert.equal((await register({ ...credentials, password: 'short' })).status, 400);
  assert.equal((await register({ ...credentials, password: 'a'.repeat(129) })).status, 400);
  assert.equal((await register({ ...credentials, email: 'invalid-email' })).status, 400);
  const response = await register({ ...credentials, email: ' STUDENT@example.com ', role: 'ADMIN' });
  assert.equal(response.status, 201);
  assert.deepEqual(response.body, {
    id: users.get(credentials.email).id, email: credentials.email, role: 'STUDENT', status: 'ACTIVE',
  });
  assert.ok(await argon2.verify(users.get(credentials.email).passwordHash, credentials.password));
  const duplicate = await register(credentials);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'EMAIL_TAKEN');
  const wrongPassword = await authPost('/api/v1/auth/login')
    .send({ ...credentials, password: 'wrong-password' });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
  const tooLong = await authPost('/api/v1/auth/login')
    .send({ ...credentials, password: 'a'.repeat(129) });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.error.code, 'VALIDATION_FAILED');

  const login = await authPost('/api/v1/auth/login').send(credentials);
  assert.equal(login.status, 200);
  assert.deepEqual(login.body, response.body);
  assert.equal(login.body.accessToken, undefined);
  assert.equal(login.body.refreshToken, undefined);

  const setCookie = getSetCookies(login.headers);
  const accessSetCookie = setCookie.find((value: string) => value.startsWith('bandup_access='));
  const refreshSetCookie = setCookie.find((value: string) => value.startsWith('bandup_refresh='));
  assert.ok(accessSetCookie);
  assert.ok(refreshSetCookie);
  assert.match(accessSetCookie, /HttpOnly/);
  assert.match(refreshSetCookie, /HttpOnly/);
  assert.match(accessSetCookie, /SameSite=Lax/);
  assert.match(refreshSetCookie, /SameSite=Lax/);
  const accessCookie = accessSetCookie.split(';')[0];
  const refreshCookie = refreshSetCookie.split(';')[0];
  const accessToken = accessCookie.slice('bandup_access='.length);
  const accessPayload = decodeJwt(accessToken);
  assert.equal(accessPayload.sub, response.body.id);
  assert.equal(accessPayload.tokenType, 'access');
  assert.equal(accessPayload.email, undefined);
  assert.equal(accessPayload.role, undefined);
  const profile = await request(app).get('/api/v1/users/me').set('Cookie', accessCookie);
  assert.equal(profile.status, 200);
  assert.equal(profile.body.id, response.body.id);
  assert.equal(profile.body.userId, undefined);

  assert.equal((await authPost('/api/v1/auth/refresh')).status, 401);
  assert.equal((await authPost('/api/v1/auth/refresh').set('Cookie', 'bandup_refresh=invalid')).status, 401);
  assert.equal((await authPost('/api/v1/auth/refresh').set('Cookie', `bandup_refresh=${accessToken}`)).status, 401);

  const expiredRefreshToken = await new SignJWT({ tokenType: 'refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('1')
    .setIssuer('bandup-api')
    .setAudience('bandup-web')
    .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
    .sign(new TextEncoder().encode(process.env.JWT_REFRESH_SECRET));
  assert.equal((await authPost('/api/v1/auth/refresh')
    .set('Cookie', `bandup_refresh=${expiredRefreshToken}`)).status, 401);

  const refreshed = await authPost('/api/v1/auth/refresh').set('Cookie', refreshCookie);
  assert.equal(refreshed.status, 200);
  assert.deepEqual(refreshed.body, { message: 'Access token refreshed' });
  const refreshedAccessCookie = getSetCookies(refreshed.headers).find(
    (value: string) => value.startsWith('bandup_access='),
  )?.split(';')[0];
  assert.ok(refreshedAccessCookie);
  assert.equal((await request(app).get('/api/v1/users/me').set('Cookie', refreshedAccessCookie)).status, 200);

  users.get(credentials.email).status = 'DEACTIVATED';
  assert.equal((await authPost('/api/v1/auth/login').send(credentials)).status, 401);
  assert.equal((await request(app).get('/api/v1/users/me').set('Cookie', accessCookie)).status, 401);
  assert.equal((await authPost('/api/v1/auth/refresh').set('Cookie', refreshCookie)).status, 401);
  users.get(credentials.email).status = 'ACTIVE';

  users.get(credentials.email).deletedAt = new Date();
  assert.equal((await authPost('/api/v1/auth/login').send(credentials)).status, 401);
  assert.equal((await authPost('/api/v1/auth/refresh').set('Cookie', refreshCookie)).status, 401);
  users.get(credentials.email).deletedAt = null;

  const logout = await authPost('/api/v1/auth/logout').set('Cookie', refreshCookie);
  assert.equal(logout.status, 200);
  assert.deepEqual(logout.body, { message: 'Logged out successfully' });
  const clearedCookies = getSetCookies(logout.headers);
  assert.ok(clearedCookies.some((value) => /bandup_access=;/.test(value)));
  assert.ok(clearedCookies.some((value) => /bandup_refresh=;/.test(value)));
  assert.equal((await authPost('/api/v1/auth/refresh')).status, 401);
  // Without a server-side session, a copied cookie remains valid until its JWT expires.
  assert.equal((await authPost('/api/v1/auth/refresh').set('Cookie', refreshCookie)).status, 200);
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
