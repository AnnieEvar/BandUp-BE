import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('user integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.JWT_REFRESH_SECRET ??= 'refresh-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }, { createAccessToken }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
  ]);

  const origin = 'http://localhost:3000';
  const email = 'profile-student@example.test';
  let userId = '';
  let cookie = '';

  const patchMe = (body: object, headers: Record<string, string> = { Cookie: cookie, Origin: origin }) =>
    request(app).patch('/api/v1/users/me').set(headers).send(body);

  before(async () => {
    await prisma.user.deleteMany({ where: { email } });
    const user = await prisma.user.create({ data: { email, passwordHash: 'x' } });
    userId = user.id;
    cookie = `bandup_access=${await createAccessToken(user.id)}`;
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  test('đặt tên hiển thị → 200, tên được cắt khoảng trắng, GET /me thấy tên mới', async () => {
    const response = await patchMe({ displayName: '  Quoc An  ' });

    assert.equal(response.status, 200);
    assert.equal(response.body.displayName, 'Quoc An');

    const me = await request(app).get('/api/v1/users/me').set('Cookie', cookie);
    assert.equal(me.body.displayName, 'Quoc An');
  });

  test('tên rỗng, toàn khoảng trắng, quá 100 ký tự hoặc có trường lạ → 400', async () => {
    for (const body of [{ displayName: '' }, { displayName: '   ' }, { displayName: 'a'.repeat(101) }, { displayName: 'An', role: 'ADMIN' }]) {
      const response = await patchMe(body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal(response.body.error.code, 'VALIDATION_FAILED');
    }
  });

  test('chưa đăng nhập → 401; thiếu Origin → 403', async () => {
    assert.equal((await patchMe({ displayName: 'An' }, { Origin: origin })).status, 401);

    const noOrigin = await patchMe({ displayName: 'An' }, { Cookie: cookie });
    assert.equal(noOrigin.status, 403);
    assert.equal(noOrigin.body.error.code, 'ORIGIN_NOT_ALLOWED');
  });

  test('tài khoản bị khóa → 401, tên không đổi', async () => {
    await prisma.user.update({ where: { id: userId }, data: { status: 'DEACTIVATED' } });

    const response = await patchMe({ displayName: 'Someone else' });
    assert.equal(response.status, 401);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    assert.equal(user.displayName, 'Quoc An');
  });
}
