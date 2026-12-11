/*
 * Integration test cho upload media, chạy trên PostgreSQL THẬT và một bucket giả trong bộ nhớ.
 * Chạy: đặt TEST_DATABASE_URL rồi `npm test`.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('media integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.JWT_REFRESH_SECRET ??= 'refresh-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }, { createAccessToken }, { useStorageForTests }, { MemoryObjectStorage }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
    import('../src/shared/storage/storage.js'),
    import('../src/shared/storage/memory-object-storage.js'),
  ]);

  const origin = 'http://localhost:3000';
  const emails = ['media-admin@example.test', 'media-student@example.test'];
  let adminCookie = '';
  let studentCookie = '';
  let files = new MemoryObjectStorage();

  const post = (path: string, body: object, cookie = adminCookie) =>
    request(app).post(path).set('Cookie', cookie).set('Origin', origin).send(body);
  const put = (path: string, body: object) =>
    request(app).put(path).set('Cookie', adminCookie).set('Origin', origin).send(body);
  const patch = (path: string, body: object) =>
    request(app).patch(path).set('Cookie', adminCookie).set('Origin', origin).send(body);

  const audioKey = 'audio/11111111-1111-4111-8111-111111111111.m4a';
  const imageKey = 'images/22222222-2222-4222-8222-222222222222.webp';

  before(async () => {
    await prisma.practiceAttempt.deleteMany();
    await prisma.question.deleteMany();
    await prisma.questionGroup.deleteMany();
    await prisma.practiceSection.deleteMany();
    await prisma.practiceTest.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });

    const admin = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x', role: 'ADMIN' } });
    const student = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x' } });
    adminCookie = `bandup_access=${await createAccessToken(admin.id)}`;
    studentCookie = `bandup_access=${await createAccessToken(student.id)}`;
  });

  after(async () => {
    useStorageForTests(null);
    await prisma.$disconnect();
  });

  describe('xin URL upload', () => {
    test('audio m4a → 201 với URL upload, header phải gửi và link xem', async () => {
      useStorageForTests(files);
      const response = await post('/api/v1/admin/uploads', { kind: 'AUDIO', contentType: 'audio/mp4', size: 5_000_000 });

      assert.equal(response.status, 201);
      assert.equal(response.body.method, 'PUT');
      assert.deepEqual(response.body.headers, { 'Content-Type': 'audio/mp4' });
      assert.match(response.body.url, /^https:\/\/storage\.test\/audio\/[0-9a-f-]{36}\.m4a$/);
      assert.ok(response.body.uploadUrl);
      assert.ok(new Date(response.body.expiresAt) > new Date());
    });

    test('SVG, sai loại, quá cỡ → 400; học viên → 403; chưa cấu hình storage → 503', async () => {
      const upload = (body: object, cookie?: string) => post('/api/v1/admin/uploads', body, cookie);

      assert.equal((await upload({ kind: 'IMAGE', contentType: 'image/svg+xml', size: 100 })).status, 400);
      assert.equal((await upload({ kind: 'AUDIO', contentType: 'image/png', size: 100 })).status, 400);
      assert.equal((await upload({ kind: 'AUDIO', contentType: 'audio/mpeg', size: 31 * 1024 * 1024 })).status, 400);
      assert.equal((await upload({ kind: 'IMAGE', contentType: 'image/png', size: 100 }, studentCookie)).status, 403);

      useStorageForTests(null);
      const notConfigured = await upload({ kind: 'IMAGE', contentType: 'image/png', size: 100 });
      assert.equal(notConfigured.status, 503);
      assert.equal(notConfigured.body.error.code, 'STORAGE_NOT_CONFIGURED');
      useStorageForTests(files);
    });
  });

  describe('lưu link media vào đề', () => {
    let sectionId = '';

    test('link ngoài bucket hoặc sai loại → 400; file không có → 422; file quá cỡ → 422', async () => {
      const create = (audioUrl: string) =>
        post('/api/v1/admin/practice-sections', { title: 'Part 1', skill: 'LISTENING', audioUrl });

      const outside = await create('https://cdn.example.test/a.mp3');
      assert.equal(outside.status, 400);
      assert.equal(outside.body.error.details[0].path, 'audioUrl');

      assert.equal((await create(files.publicUrl(imageKey))).status, 400);

      const missing = await create(files.publicUrl(audioKey));
      assert.equal(missing.status, 422);
      assert.equal(missing.body.error.code, 'MEDIA_INVALID');

      files.put(audioKey, 40 * 1024 * 1024, 'audio/mp4');
      assert.equal((await create(files.publicUrl(audioKey))).status, 422);
    });

    test('file hợp lệ → lưu đúng link; gửi lại link đang lưu thì không kiểm tra lại', async () => {
      files.put(audioKey, 5_000_000, 'audio/mp4');
      const created = await post('/api/v1/admin/practice-sections', {
        title: 'Part 1', skill: 'LISTENING', audioUrl: files.publicUrl(audioKey),
      });
      assert.equal(created.status, 201);
      assert.equal(created.body.audioUrl, files.publicUrl(audioKey));
      sectionId = created.body.id;

      files = new MemoryObjectStorage();
      useStorageForTests(files);
      const unchanged = await patch(`/api/v1/admin/practice-sections/${sectionId}`, {
        title: 'Part 1 (sửa tên)', audioUrl: created.body.audioUrl,
      });
      assert.equal(unchanged.status, 200);
    });

    test('ảnh của nhóm câu MAP phải là ảnh đã upload', async () => {
      const group = {
        questionType: 'MAP_DIAGRAM',
        instruction: 'Label the map.',
        sharedOptions: { options: [{ key: 'A' }, { key: 'B' }], allowReuse: false },
        imageUrl: files.publicUrl(imageKey),
      };
      assert.equal((await post(`/api/v1/admin/practice-sections/${sectionId}/groups`, group)).status, 422);

      files.put(imageKey, 200_000, 'image/webp');
      assert.equal((await post(`/api/v1/admin/practice-sections/${sectionId}/groups`, group)).status, 201);
    });
  });

  describe('ảnh bìa', () => {
    test('đổi bìa khi bộ đề ACTIVE → 200, trạng thái giữ nguyên; khách thấy bìa; null để bỏ bìa', async () => {
      files.put(imageKey, 200_000, 'image/webp');
      const test = await prisma.practiceTest.create({ data: { skill: 'READING', title: 'Có bìa', status: 'ACTIVE' } });

      const changed = await put(`/api/v1/admin/practice-tests/${test.id}/cover`, { coverImageUrl: files.publicUrl(imageKey) });
      assert.equal(changed.status, 200);
      assert.equal(changed.body.status, 'ACTIVE');
      assert.equal(changed.body.coverImageUrl, files.publicUrl(imageKey));

      const guest = await request(app).get('/api/v1/practice/tests');
      assert.equal(guest.body.items.find((item: any) => item.id === test.id).coverImageUrl, files.publicUrl(imageKey));

      const removed = await put(`/api/v1/admin/practice-tests/${test.id}/cover`, { coverImageUrl: null });
      assert.equal(removed.body.coverImageUrl, null);
    });

    test('bìa section: ảnh không có → 422; section đã xóa mềm → 409', async () => {
      const section = await prisma.practiceSection.create({ data: { skill: 'READING', title: 'Bìa section', contentText: 'x' } });
      const missing = await put(`/api/v1/admin/practice-sections/${section.id}/cover`, {
        coverImageUrl: files.publicUrl('images/33333333-3333-4333-8333-333333333333.png'),
      });
      assert.equal(missing.status, 422);

      const deleted = await prisma.practiceSection.create({
        data: { skill: 'READING', title: 'Đã xóa', contentText: 'x', status: 'INACTIVE', deletedAt: new Date() },
      });
      const refused = await put(`/api/v1/admin/practice-sections/${deleted.id}/cover`, { coverImageUrl: null });
      assert.equal(refused.status, 409);
    });
  });
}
