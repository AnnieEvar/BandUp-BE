/*
 * Integration test cho avatar và quản lý tài khoản của admin, chạy trên PostgreSQL THẬT
 * và một bucket giả trong bộ nhớ. Chạy: đặt TEST_DATABASE_URL rồi `npm test`.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('account integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }, { createAccessToken }, { useStorageForTests }, { MemoryObjectStorage }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
    import('../src/shared/storage/storage.js'),
    import('../src/shared/storage/memory-object-storage.js'),
  ]);

  const origin = 'http://localhost:3000';
  const emails = ['acc-admin@example.test', 'acc-student@example.test', 'acc-other@example.test', 'acc-teacher@example.test'];
  const ids = { admin: '', student: '', other: '' };
  const cookies = { admin: '', student: '', other: '' };
  const files = new MemoryObjectStorage();

  const as = (cookie: string) => ({
    get: (path: string) => request(app).get(path).set('Cookie', cookie),
    post: (path: string, body: object) => request(app).post(path).set('Cookie', cookie).set('Origin', origin).send(body),
    put: (path: string, body: object) => request(app).put(path).set('Cookie', cookie).set('Origin', origin).send(body),
    patch: (path: string, body: object) => request(app).patch(path).set('Cookie', cookie).set('Origin', origin).send(body),
  });

  before(async () => {
    useStorageForTests(files);
    await prisma.user.deleteMany({ where: { email: { in: emails } } });

    const admin = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x', role: 'ADMIN', displayName: 'Admin' } });
    const student = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x', displayName: 'Acc Lan Anh' } });
    const other = await prisma.user.create({ data: { email: emails[2], passwordHash: 'x' } });
    await prisma.user.create({ data: { email: emails[3], passwordHash: 'x', role: 'TEACHER', status: 'DEACTIVATED' } });
    Object.assign(ids, { admin: admin.id, student: student.id, other: other.id });
    cookies.admin = `bandup_access=${await createAccessToken(admin.id)}`;
    cookies.student = `bandup_access=${await createAccessToken(student.id)}`;
    cookies.other = `bandup_access=${await createAccessToken(other.id)}`;
  });

  after(async () => {
    useStorageForTests(null);
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  describe('avatar', () => {
    test('xin URL upload: ảnh ≤ 2 MB, file nằm dưới avatars/<userId>/', async () => {
      const response = await as(cookies.student).post('/api/v1/users/me/avatar-upload', { contentType: 'image/png', size: 150_000 });
      assert.equal(response.status, 201);
      assert.match(response.body.url, new RegExp(`^https://storage.test/avatars/${ids.student}/[0-9a-f-]{36}\\.png$`));

      const tooBig = await as(cookies.student).post('/api/v1/users/me/avatar-upload', { contentType: 'image/png', size: 3 * 1024 * 1024 });
      assert.equal(tooBig.status, 400);
      const svg = await as(cookies.student).post('/api/v1/users/me/avatar-upload', { contentType: 'image/svg+xml', size: 1000 });
      assert.equal(svg.status, 400);
      assert.equal((await as('').post('/api/v1/users/me/avatar-upload', { contentType: 'image/png', size: 1000 })).status, 401);
    });

    test('đặt avatar đã upload → 200; gỡ bằng null; file chưa upload → 422', async () => {
      const { body } = await as(cookies.student).post('/api/v1/users/me/avatar-upload', { contentType: 'image/webp', size: 1000 });
      const key = body.url.slice('https://storage.test/'.length);

      const missing = await as(cookies.student).patch('/api/v1/users/me', { avatarUrl: body.url });
      assert.equal(missing.status, 422);
      assert.equal(missing.body.error.code, 'MEDIA_INVALID');

      files.put(key, 1000, 'image/webp');
      const saved = await as(cookies.student).patch('/api/v1/users/me', { avatarUrl: body.url });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.avatarUrl, body.url);
      assert.equal(saved.body.displayName, 'Acc Lan Anh', 'tên giữ nguyên');

      const removed = await as(cookies.student).patch('/api/v1/users/me', { avatarUrl: null });
      assert.equal(removed.body.avatarUrl, null);
    });

    test('không dùng được ảnh của người khác hoặc ảnh đề thi; body rỗng → 400', async () => {
      const { body } = await as(cookies.student).post('/api/v1/users/me/avatar-upload', { contentType: 'image/jpeg', size: 1000 });
      files.put(body.url.slice('https://storage.test/'.length), 1000, 'image/jpeg');

      const someoneElse = await as(cookies.other).patch('/api/v1/users/me', { avatarUrl: body.url });
      assert.equal(someoneElse.status, 400);

      const examImage = await as(cookies.student).patch('/api/v1/users/me', { avatarUrl: 'https://storage.test/images/22222222-2222-4222-8222-222222222222.jpg' });
      assert.equal(examImage.status, 400);

      assert.equal((await as(cookies.student).patch('/api/v1/users/me', {})).status, 400);
    });
  });

  describe('admin quản lý tài khoản', () => {
    test('danh sách: chỉ ADMIN; lọc theo role, status và tìm theo email hoặc tên', async () => {
      assert.equal((await as(cookies.student).get('/api/v1/admin/users')).status, 403);

      const all = await as(cookies.admin).get('/api/v1/admin/users?pageSize=100');
      assert.equal(all.status, 200);
      assert.ok(all.body.items.some((user: { id: string }) => user.id === ids.student));

      const found = await as(cookies.admin).get('/api/v1/admin/users?q=acc%20lan%20anh');
      assert.deepEqual(found.body.items.map((user: { id: string }) => user.id), [ids.student]);

      const teachers = await as(cookies.admin).get('/api/v1/admin/users?role=TEACHER&status=DEACTIVATED&q=acc-');
      assert.equal(teachers.body.total, 1);
      assert.equal(teachers.body.items[0].email, emails[3]);
    });

    test('khóa: thu hồi mọi phiên, chặn API ngay; mở lại thì dùng tiếp', async () => {
      await prisma.session.create({ data: { userId: ids.other, tokenHash: 'a'.repeat(64), expiresAt: new Date(Date.now() + 60_000) } });

      const blocked = await as(cookies.admin).put(`/api/v1/admin/users/${ids.other}/status`, { status: 'DEACTIVATED' });
      assert.equal(blocked.status, 200);
      assert.equal(blocked.body.status, 'DEACTIVATED');

      const sessions = await prisma.session.findMany({ where: { userId: ids.other } });
      assert.ok(sessions.every((session) => session.revokedAt !== null));
      assert.equal((await as(cookies.other).get('/api/v1/users/me')).status, 401);

      const again = await as(cookies.admin).put(`/api/v1/admin/users/${ids.other}/status`, { status: 'DEACTIVATED' });
      assert.equal(again.status, 200, 'gửi lại trạng thái cũ không lỗi');

      const restored = await as(cookies.admin).put(`/api/v1/admin/users/${ids.other}/status`, { status: 'ACTIVE' });
      assert.equal(restored.body.status, 'ACTIVE');
      assert.equal((await as(cookies.other).get('/api/v1/users/me')).status, 200);
    });

    test('không khóa được tài khoản ADMIN (kể cả chính mình); id lạ → 404', async () => {
      const self = await as(cookies.admin).put(`/api/v1/admin/users/${ids.admin}/status`, { status: 'DEACTIVATED' });
      assert.equal(self.status, 409);
      assert.equal(self.body.error.code, 'ADMIN_PROTECTED');

      const unknown = await as(cookies.admin).put('/api/v1/admin/users/00000000-0000-4000-8000-000000000000/status', { status: 'ACTIVE' });
      assert.equal(unknown.status, 404);
    });
  });
}
