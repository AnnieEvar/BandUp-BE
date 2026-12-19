/*
 * Integration test cho đăng nhập, phiên (bảng sessions) và đổi mật khẩu, chạy trên PostgreSQL THẬT.
 * Chạy: đặt TEST_DATABASE_URL rồi `npm test`.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import * as argon2 from 'argon2';
import { decodeJwt } from 'jose';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('auth integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
  ]);

  const origin = 'http://localhost:3000';
  const emails = ['auth-student@example.test', 'auth-other@example.test'];
  const credentials = { email: emails[0], password: 'a-test-password' };

  const post = (path: string, cookie = '') => request(app).post(`/api/v1/auth${path}`).set('Origin', origin).set('Cookie', cookie);

  function cookiesOf(response: request.Response) {
    const header = response.headers['set-cookie'] as unknown as string[] | undefined;
    const pairs = (header ?? []).map((value) => value.split(';')[0]);
    return {
      raw: header ?? [],
      access: pairs.find((pair) => pair.startsWith('bandup_access=')) ?? null,
      refresh: pairs.find((pair) => pair.startsWith('bandup_refresh=')) ?? null,
    };
  }

  async function login(password = credentials.password) {
    const response = await post('/login').send({ ...credentials, password });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return cookiesOf(response);
  }

  const sessionsOf = async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: credentials.email } });
    return prisma.session.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
  };

  before(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  describe('đăng ký và đăng nhập', () => {
    test('đăng ký: kiểm tra dữ liệu, bỏ qua role, chuẩn hóa email, chặn email trùng', async () => {
      assert.equal((await post('/register').send({ ...credentials, password: 'short' })).status, 400);
      assert.equal((await post('/register').send({ ...credentials, password: 'a'.repeat(129) })).status, 400);
      assert.equal((await post('/register').send({ ...credentials, email: 'invalid-email' })).status, 400);

      const response = await post('/register').send({ ...credentials, email: ' AUTH-Student@example.test ', role: 'ADMIN' });
      assert.equal(response.status, 201);
      assert.equal(response.body.email, credentials.email);
      assert.equal(response.body.role, 'STUDENT');
      assert.equal(response.body.status, 'ACTIVE');

      const user = await prisma.user.findUniqueOrThrow({ where: { email: credentials.email } });
      assert.ok(await argon2.verify(user.passwordHash, credentials.password));

      const duplicate = await post('/register').send(credentials);
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.error.code, 'EMAIL_TAKEN');
    });

    test('sai mật khẩu → 401; đúng → 2 cookie HttpOnly, một phiên mới, body không có token', async () => {
      const wrong = await post('/login').send({ ...credentials, password: 'wrong-password' });
      assert.equal(wrong.status, 401);
      assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');

      const response = await post('/login').send(credentials);
      assert.equal(response.status, 200);
      assert.equal(response.body.accessToken, undefined);
      assert.equal(response.body.refreshToken, undefined);

      const cookies = cookiesOf(response);
      assert.ok(cookies.raw.every((value) => /HttpOnly/.test(value) && /SameSite=Lax/.test(value)));
      assert.ok(cookies.raw.some((value) => /^bandup_refresh=.*Path=\/api\/v1\/auth/.test(value)));

      const payload = decodeJwt(cookies.access!.slice('bandup_access='.length));
      assert.equal(payload.sub, response.body.id);
      assert.equal(payload.role, undefined);

      const me = await request(app).get('/api/v1/users/me').set('Cookie', cookies.access!);
      assert.equal(me.status, 200);

      const sessions = await sessionsOf();
      assert.equal(sessions.length, 1);
      assert.notEqual(sessions[0].tokenHash, cookies.refresh!.slice('bandup_refresh='.length), 'chỉ lưu hash');
    });
  });

  describe('refresh và đăng xuất', () => {
    test('refresh cấp access mới và đổi refresh token; cookie lạ hoặc thiếu → 401', async () => {
      const first = await login();

      assert.equal((await post('/refresh')).status, 401);
      assert.equal((await post('/refresh', 'bandup_refresh=not-a-real-token')).status, 401);

      const refreshed = await post('/refresh', first.refresh!);
      assert.equal(refreshed.status, 200);
      const second = cookiesOf(refreshed);
      assert.ok(second.access);
      assert.ok(second.refresh);
      assert.notEqual(second.refresh, first.refresh);

      assert.equal((await post('/refresh', second.refresh)).status, 200);
    });

    test('hai tab refresh cùng lúc: cookie cũ trong 30 giây vẫn được access, không đổi refresh', async () => {
      const first = await login();
      const rotated = cookiesOf(await post('/refresh', first.refresh!));

      const late = await post('/refresh', first.refresh!);
      assert.equal(late.status, 200);
      assert.ok(cookiesOf(late).access);
      assert.equal(cookiesOf(late).refresh, null);

      assert.equal((await post('/refresh', rotated.refresh!)).status, 200);
    });

    test('dùng lại refresh token cũ sau 30 giây → 401 và cả phiên bị thu hồi', async () => {
      const first = await login();
      const rotated = cookiesOf(await post('/refresh', first.refresh!));
      await prisma.session.updateMany({ where: { rotatedAt: { not: null } }, data: { rotatedAt: new Date(Date.now() - 60_000) } });

      const reused = await post('/refresh', first.refresh!);
      assert.equal(reused.status, 401);
      assert.ok(cookiesOf(reused).raw.some((value) => /bandup_refresh=;/.test(value)), 'xóa cookie');

      assert.equal((await post('/refresh', rotated.refresh!)).status, 401, 'token mới cũng hết dùng được');
    });

    test('phiên quá 3 ngày → 401', async () => {
      const { refresh } = await login();
      const sessions = await sessionsOf();
      await prisma.session.update({ where: { id: sessions.at(-1)!.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

      assert.equal((await post('/refresh', refresh!)).status, 401);
    });

    test('đăng xuất thu hồi phiên: cookie đã chép cũng không refresh được nữa', async () => {
      const { refresh } = await login();

      const logout = await post('/logout', refresh!);
      assert.equal(logout.status, 200);
      assert.ok(cookiesOf(logout).raw.some((value) => /bandup_access=;/.test(value)));
      assert.ok(cookiesOf(logout).raw.some((value) => /bandup_refresh=;/.test(value)));

      assert.equal((await post('/refresh', refresh!)).status, 401);
      assert.equal((await post('/logout')).status, 200, 'không có cookie vẫn 200');
    });

    test('đăng nhập dọn các phiên đã hết hạn hoặc bị thu hồi của chính user đó', async () => {
      await login();
      const sessions = await sessionsOf();
      assert.ok(sessions.every((session) => session.revokedAt === null && session.expiresAt > new Date()));
    });
  });

  describe('tài khoản bị khóa', () => {
    test('đúng mật khẩu → 403 ACCOUNT_DEACTIVATED; sai mật khẩu vẫn 401; refresh → 401', async () => {
      const { refresh } = await login();
      await prisma.user.update({ where: { email: credentials.email }, data: { status: 'DEACTIVATED' } });

      const blocked = await post('/login').send(credentials);
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.error.code, 'ACCOUNT_DEACTIVATED');
      assert.equal((await post('/login').send({ ...credentials, password: 'wrong-password' })).status, 401);
      assert.equal((await post('/refresh', refresh!)).status, 401);

      await prisma.user.update({ where: { email: credentials.email }, data: { status: 'ACTIVE' } });
    });
  });

  describe('đổi mật khẩu', () => {
    const changePassword = (cookie: string, body: object) =>
      request(app).put('/api/v1/auth/password').set('Origin', origin).set('Cookie', cookie).send(body);

    test('chưa đăng nhập → 401; sai mật khẩu hiện tại → 422; mật khẩu mới quá ngắn → 400', async () => {
      const { access, refresh } = await login();
      const cookie = `${access}; ${refresh}`;

      assert.equal((await changePassword('', { currentPassword: credentials.password, newPassword: 'new-password' })).status, 401);

      const wrong = await changePassword(cookie, { currentPassword: 'not-it', newPassword: 'new-password' });
      assert.equal(wrong.status, 422);
      assert.equal(wrong.body.error.code, 'WRONG_PASSWORD');

      assert.equal((await changePassword(cookie, { currentPassword: credentials.password, newPassword: 'short' })).status, 400);
    });

    test('đổi xong: thiết bị khác bị đăng xuất, thiết bị đang dùng vẫn refresh được, mật khẩu cũ hết dùng', async () => {
      const otherDevice = await login();
      const thisDevice = await login();

      const response = await changePassword(`${thisDevice.access}; ${thisDevice.refresh}`, {
        currentPassword: credentials.password,
        newPassword: 'brand-new-password',
      });
      assert.equal(response.status, 204);

      assert.equal((await post('/refresh', otherDevice.refresh!)).status, 401);
      assert.equal((await post('/refresh', thisDevice.refresh!)).status, 200);

      assert.equal((await post('/login').send(credentials)).status, 401);
      await login('brand-new-password');
    });
  });
}
