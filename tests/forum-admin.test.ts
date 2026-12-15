import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('forum admin integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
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

  const files = new MemoryObjectStorage();
  const imageUrl = 'https://storage.test/images/00000000-0000-4000-8000-000000000011.webp';
  const audioUrl = 'https://storage.test/audio/00000000-0000-4000-8000-000000000012.mp3';
  files.put('images/00000000-0000-4000-8000-000000000011.webp', 1000, 'image/webp');
  files.put('audio/00000000-0000-4000-8000-000000000012.mp3', 1000, 'audio/mpeg');

  const base = '/api/v1/admin';
  const origin = 'http://localhost:3000';
  const emails = ['forum-admin@example.test', 'forum-student@example.test'];
  let cookie = '';
  let studentCookie = '';

  const api = {
    get: (path: string) => request(app).get(base + path).set('Cookie', cookie),
    post: (path: string, body?: object) => request(app).post(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    put: (path: string, body: object) => request(app).put(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    patch: (path: string, body: object) => request(app).patch(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    delete: (path: string) => request(app).delete(base + path).set('Cookie', cookie).set('Origin', origin),
  };
  const errorCode = (response: request.Response) => response.body.error?.code;
  const createSection = (body: object) => api.post('/forum-sections', body);

  before(async () => {
    useStorageForTests(files);
    await prisma.vote.deleteMany();
    await prisma.comment.deleteMany();
    await prisma.submissionAnswer.deleteMany();
    await prisma.submission.deleteMany();
    await prisma.forumSection.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });

    const admin = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x', role: 'ADMIN' } });
    const student = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x' } });
    cookie = `bandup_access=${await createAccessToken(admin.id)}`;
    studentCookie = `bandup_access=${await createAccessToken(student.id)}`;
  });

  after(async () => {
    useStorageForTests(null);
    await prisma.forumSection.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  describe('tạo section', () => {
    test('Writing Task 2 Discussion → 201, DRAFT, chưa sẵn sàng công bố vì chưa có câu', async () => {
      const response = await createSection({ skill: 'WRITING', part: 2, title: 'Science vs social', category: 'DISCUSSION' });

      assert.equal(response.status, 201);
      assert.equal(response.body.status, 'DRAFT');
      assert.equal(response.body.publishedAt, null);
      assert.equal(response.body.publishCheck.ready, false);
      assert.equal(response.body.publishCheck.issues[0].code, 'NO_QUESTIONS');
    });

    test('Writing part 3, Writing thiếu category, Task 2 dùng loại biểu đồ, Speaking có category → 400', async () => {
      const bodies = [
        { skill: 'WRITING', part: 3, title: 't', category: 'DISCUSSION' },
        { skill: 'WRITING', part: 1, title: 't' },
        { skill: 'WRITING', part: 2, title: 't', category: 'BAR_CHART' },
        { skill: 'SPEAKING', part: 1, title: 't', category: 'MAP' },
      ];
      for (const body of bodies) {
        const response = await createSection(body);
        assert.equal(response.status, 400, JSON.stringify(body));
        assert.equal(errorCode(response), 'VALIDATION_FAILED');
      }
    });

    test('ảnh bìa không có trong kho → 422 MEDIA_INVALID', async () => {
      const response = await createSection({
        skill: 'SPEAKING',
        part: 1,
        title: 't',
        coverImageUrl: 'https://storage.test/images/00000000-0000-4000-8000-000000000099.webp',
      });
      assert.equal(response.status, 422);
      assert.equal(errorCode(response), 'MEDIA_INVALID');
    });

    test('học viên gọi API admin → 403', async () => {
      const response = await request(app)
        .post(`${base}/forum-sections`)
        .set('Cookie', studentCookie)
        .set('Origin', origin)
        .send({ skill: 'SPEAKING', part: 1, title: 't' });
      assert.equal(response.status, 403);
    });
  });

  describe('Writing Task 1: soạn, công bố, sửa sau khi công bố', () => {
    let sectionId = '';
    let questionId = '';

    test('thêm câu không ảnh → 201; câu thứ hai → 422 SECTION_FULL; câu có thời gian → 400', async () => {
      sectionId = (await createSection({ skill: 'WRITING', part: 1, title: 'Online shopping', category: 'BAR_CHART' })).body.id;

      const added = await api.post(`/forum-sections/${sectionId}/questions`, { content: 'The bar chart shows...' });
      assert.equal(added.status, 201);
      assert.equal(added.body.questions.length, 1);
      assert.equal(added.body.questions[0].timeLimitSeconds, null);
      questionId = added.body.questions[0].id;

      const second = await api.post(`/forum-sections/${sectionId}/questions`, { content: 'Another' });
      assert.equal(second.status, 422);
      assert.equal(errorCode(second), 'SECTION_FULL');

      const withTime = await api.patch(`/forum-questions/${questionId}`, { timeLimitSeconds: 60 });
      assert.equal(withTime.status, 400);
    });

    test('công bố khi chưa có ảnh → 422 IMAGE_MISSING; có ảnh → 200, có publishedAt', async () => {
      const early = await api.put(`/forum-sections/${sectionId}/status`, { status: 'ACTIVE' });
      assert.equal(early.status, 422);
      assert.equal(errorCode(early), 'PUBLISH_CHECK_FAILED');
      assert.equal(early.body.error.details[0].code, 'IMAGE_MISSING');

      assert.equal((await api.patch(`/forum-questions/${questionId}`, { imageUrl })).status, 200);

      const published = await api.put(`/forum-sections/${sectionId}/status`, { status: 'ACTIVE' });
      assert.equal(published.status, 200);
      assert.equal(published.body.status, 'ACTIVE');
      assert.ok(published.body.publishedAt);
      assert.equal(published.body.contentEditedAt, null);
    });

    test('sau khi công bố: đổi part, thêm câu, xóa section → 409; sửa tiêu đề → có contentEditedAt; đổi ảnh bìa → 200', async () => {
      assert.equal(errorCode(await api.patch(`/forum-sections/${sectionId}`, { part: 2, category: 'DISCUSSION' })), 'SECTION_NOT_DRAFT');
      assert.equal(errorCode(await api.post(`/forum-sections/${sectionId}/questions`, { content: 'x' })), 'SECTION_NOT_DRAFT');
      assert.equal(errorCode(await api.delete(`/forum-sections/${sectionId}`)), 'SECTION_NOT_DRAFT');

      const renamed = await api.patch(`/forum-sections/${sectionId}`, { title: 'Online shopping 2010-2020' });
      assert.equal(renamed.status, 200);
      assert.ok(renamed.body.contentEditedAt);

      const cover = await api.patch(`/forum-sections/${sectionId}`, { coverImageUrl: imageUrl });
      assert.equal(cover.status, 200);
      assert.equal(cover.body.coverImageUrl, imageUrl);
    });

    test('ACTIVE → INACTIVE → ACTIVE được; gửi DRAFT → 400', async () => {
      assert.equal((await api.put(`/forum-sections/${sectionId}/status`, { status: 'INACTIVE' })).body.status, 'INACTIVE');
      assert.equal((await api.put(`/forum-sections/${sectionId}/status`, { status: 'ACTIVE' })).body.status, 'ACTIVE');
      assert.equal((await api.put(`/forum-sections/${sectionId}/status`, { status: 'DRAFT' })).status, 400);
    });

    test('Task 2 có ảnh → 400', async () => {
      const task2 = (await createSection({ skill: 'WRITING', part: 2, title: 't', category: 'AGREE_DISAGREE' })).body.id;
      const response = await api.post(`/forum-sections/${task2}/questions`, { content: 'Essay', imageUrl });
      assert.equal(response.status, 400);
    });
  });

  describe('Speaking', () => {
    test('Part 1: thời gian mặc định 35; có cue card hoặc ảnh → 400; thiếu audio thì không công bố được', async () => {
      const sectionId = (await createSection({ skill: 'SPEAKING', part: 1, title: 'Your hometown' })).body.id;

      const added = await api.post(`/forum-sections/${sectionId}/questions`, { content: 'Where is your hometown?' });
      assert.equal(added.body.questions[0].timeLimitSeconds, 35);

      assert.equal((await api.post(`/forum-sections/${sectionId}/questions`, { content: 'q', cueCard: 'x' })).status, 400);
      assert.equal((await api.post(`/forum-sections/${sectionId}/questions`, { content: 'q', imageUrl })).status, 400);

      const publish = await api.put(`/forum-sections/${sectionId}/status`, { status: 'ACTIVE' });
      assert.equal(publish.status, 422);
      assert.equal(publish.body.error.details[0].code, 'AUDIO_MISSING');
    });

    test('Part 2: thời gian mặc định 120, cần cue card và audio để công bố', async () => {
      const sectionId = (await createSection({ skill: 'SPEAKING', part: 2, title: 'Describe a city' })).body.id;
      const added = await api.post(`/forum-sections/${sectionId}/questions`, { content: 'Describe a city', examinerAudioUrl: audioUrl });
      assert.equal(added.body.questions[0].timeLimitSeconds, 120);

      const publish = await api.put(`/forum-sections/${sectionId}/status`, { status: 'ACTIVE' });
      assert.equal(publish.body.error.details[0].code, 'CUE_CARD_MISSING');

      await api.patch(`/forum-questions/${added.body.questions[0].id}`, { cueCard: 'When you visited it\nWhat you did there' });
      assert.equal((await api.put(`/forum-sections/${sectionId}/status`, { status: 'ACTIVE' })).status, 200);
    });

    test('sắp xếp và xóa câu: thứ tự được đánh lại liền mạch', async () => {
      const sectionId = (await createSection({ skill: 'SPEAKING', part: 3, title: 'Cities' })).body.id;
      for (const content of ['A', 'B', 'C']) {
        await api.post(`/forum-sections/${sectionId}/questions`, { content, examinerAudioUrl: audioUrl, timeLimitSeconds: 40 });
      }
      const ids = (await api.get(`/forum-sections/${sectionId}`)).body.questions.map((q: { id: string }) => q.id);

      const reordered = await api.put(`/forum-sections/${sectionId}/question-order`, { questionIds: [ids[2], ids[0], ids[1]] });
      assert.deepEqual(reordered.body.questions.map((q: { content: string }) => q.content), ['C', 'A', 'B']);
      assert.equal(errorCode(await api.put(`/forum-sections/${sectionId}/question-order`, { questionIds: [ids[0]] })), 'ORDER_SET_MISMATCH');

      const afterDelete = await api.delete(`/forum-questions/${ids[2]}`);
      assert.deepEqual(afterDelete.body.questions.map((q: { content: string; questionOrder: number }) => [q.content, q.questionOrder]), [['A', 1], ['B', 2]]);
    });

    test('section DRAFT xóa được → 204, sau đó 404', async () => {
      const sectionId = (await createSection({ skill: 'SPEAKING', part: 1, title: 'Temp' })).body.id;
      assert.equal((await api.delete(`/forum-sections/${sectionId}`)).status, 204);
      assert.equal((await api.get(`/forum-sections/${sectionId}`)).status, 404);
    });

    test('danh sách lọc theo skill và part', async () => {
      const response = await api.get('/forum-sections?skill=SPEAKING&part=2');
      assert.equal(response.status, 200);
      assert.ok(response.body.items.length >= 1);
      assert.ok(response.body.items.every((item: { skill: string; part: number }) => item.skill === 'SPEAKING' && item.part === 2));
    });
  });
}
