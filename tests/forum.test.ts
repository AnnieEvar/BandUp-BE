import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('forum integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }, { createAccessToken }, { countWords }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
    import('../src/modules/forum/domain/word-count.js'),
  ]);

  const base = '/api/v1/forum';
  const origin = 'http://localhost:3000';
  const emails = ['forum-an@example.test', 'forum-binh@example.test', 'forum-noname@example.test', 'forum-boss@example.test'];
  const cookies = { an: '', binh: '', noName: '', admin: '' };
  let task2Id = '';
  let task2QuestionId = '';
  let archivedId = '';
  let archivedQuestionId = '';
  let speakingId = '';

  const as = (cookie: string) => ({
    get: (path: string) => request(app).get(base + path).set('Cookie', cookie),
    post: (path: string, body: object) => request(app).post(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    put: (path: string, body: object) => request(app).put(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    patch: (path: string, body: object) => request(app).patch(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    delete: (path: string) => request(app).delete(base + path).set('Cookie', cookie).set('Origin', origin),
  });
  const guest = { get: (path: string) => request(app).get(base + path) };
  const errorCode = (response: request.Response) => response.body.error?.code;
  const essay = (questionId: string, content = 'In recent years, well-known universities have expanded.') => ({
    visibility: 'PUBLIC',
    durationSeconds: 1800,
    answers: [{ questionId, content }],
  });

  async function publishedSection(data: { skill: 'WRITING' | 'SPEAKING'; part: number; category?: 'DISCUSSION' | 'BAR_CHART'; title: string }, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') {
    const section = await prisma.forumSection.create({
      data: {
        ...data,
        status,
        publishedAt: new Date(),
        questions: { create: [{ questionOrder: 1, content: `${data.title} prompt`, timeLimitSeconds: data.skill === 'SPEAKING' ? 35 : null }] },
      },
      select: { id: true, questions: { select: { id: true } } },
    });
    return { id: section.id, questionId: section.questions[0].id };
  }

  before(async () => {
    await prisma.grading.deleteMany();

    await prisma.vote.deleteMany();
    await prisma.comment.deleteMany();
    await prisma.submissionAnswer.deleteMany();
    await prisma.submission.deleteMany();
    await prisma.forumSection.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });

    const an = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x', displayName: 'An' } });
    const binh = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x', displayName: 'Binh' } });
    const noName = await prisma.user.create({ data: { email: emails[2], passwordHash: 'x' } });
    const admin = await prisma.user.create({ data: { email: emails[3], passwordHash: 'x', role: 'ADMIN', displayName: 'Admin' } });
    cookies.an = `bandup_access=${await createAccessToken(an.id)}`;
    cookies.binh = `bandup_access=${await createAccessToken(binh.id)}`;
    cookies.noName = `bandup_access=${await createAccessToken(noName.id)}`;
    cookies.admin = `bandup_access=${await createAccessToken(admin.id)}`;

    ({ id: task2Id, questionId: task2QuestionId } = await publishedSection({ skill: 'WRITING', part: 2, category: 'DISCUSSION', title: 'Science vs social' }));
    ({ id: archivedId, questionId: archivedQuestionId } = await publishedSection({ skill: 'WRITING', part: 1, category: 'BAR_CHART', title: 'Old chart' }, 'INACTIVE'));
    ({ id: speakingId } = await publishedSection({ skill: 'SPEAKING', part: 2, title: 'Describe a city' }));
    await prisma.forumSection.create({ data: { skill: 'WRITING', part: 2, category: 'DISCUSSION', title: 'Draft only' } });
  });

  after(async () => {
    await prisma.grading.deleteMany();

    await prisma.vote.deleteMany();
    await prisma.submissionAnswer.deleteMany();
    await prisma.submission.deleteMany();
    await prisma.forumSection.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  test('đếm từ theo luật trong spec', () => {
    assert.equal(countWords('well-known 2,000 U.K. don\'t'), 4);
    assert.equal(countWords('Hello - world …  '), 2);
    assert.equal(countWords('   '), 0);
  });

  describe('danh mục section', () => {
    test('khách thấy section đã công bố (kể cả lưu trữ), không thấy DRAFT; mySubmissionCount là null', async () => {
      const response = await guest.get('/sections');
      assert.equal(response.status, 200);
      const titles = response.body.items.map((item: { title: string }) => item.title);
      assert.ok(titles.includes('Science vs social'));
      assert.ok(titles.includes('Old chart'));
      assert.ok(!titles.includes('Draft only'));
      assert.ok(response.body.items.every((item: { mySubmissionCount: number | null }) => item.mySubmissionCount === null));
    });

    test('chi tiết: Writing Task 2 gợi ý 40 phút; Speaking Part 2 chuẩn bị 60 giây; DRAFT → 404', async () => {
      const writing = await guest.get(`/sections/${task2Id}`);
      assert.equal(writing.body.suggestedMinutes, 40);
      assert.equal(writing.body.prepSeconds, null);
      assert.equal(writing.body.questions.length, 1);

      const speaking = await guest.get(`/sections/${speakingId}`);
      assert.equal(speaking.body.prepSeconds, 60);
      assert.equal(speaking.body.suggestedMinutes, null);

      const draft = await prisma.forumSection.findFirstOrThrow({ where: { title: 'Draft only' } });
      assert.equal((await guest.get(`/sections/${draft.id}`)).status, 404);
    });
  });

  describe('nộp bài Writing', () => {
    let publicId = '';
    let privateId = '';

    test('học viên có tên nộp bài → 201, BE tự đếm từ', async () => {
      const response = await as(cookies.an).post(`/sections/${task2Id}/submissions`, essay(task2QuestionId));
      assert.equal(response.status, 201);
      assert.equal(response.body.wordCount, 7);
      assert.equal(response.body.author.displayName, 'An');
      assert.equal(response.body.permissions.canEdit, true);
      publicId = response.body.id;

      const hidden = await as(cookies.an).post(`/sections/${task2Id}/submissions`, { ...essay(task2QuestionId, 'Private draft'), visibility: 'PRIVATE' });
      privateId = hidden.body.id;
    });

    test('chưa đặt tên → 422; section lưu trữ → 409; câu của section khác → 400; admin → 403; khách → 401', async () => {
      assert.equal(errorCode(await as(cookies.noName).post(`/sections/${task2Id}/submissions`, essay(task2QuestionId))), 'DISPLAY_NAME_REQUIRED');
      assert.equal(errorCode(await as(cookies.an).post(`/sections/${archivedId}/submissions`, essay(archivedQuestionId))), 'SECTION_ARCHIVED');
      assert.equal((await as(cookies.an).post(`/sections/${speakingId}/submissions`, essay(task2QuestionId))).status, 400);
      assert.equal((await as(cookies.admin).post(`/sections/${task2Id}/submissions`, essay(task2QuestionId))).status, 403);
      assert.equal((await request(app).post(`${base}/sections/${task2Id}/submissions`).set('Origin', origin).send(essay(task2QuestionId))).status, 401);
    });

    test('câu hỏi của section khác, hoặc nộp thiếu/trùng câu → 400', async () => {
      assert.equal((await as(cookies.an).post(`/sections/${task2Id}/submissions`, essay(archivedQuestionId))).status, 400);

      const twice = { ...essay(task2QuestionId), answers: [{ questionId: task2QuestionId, content: 'a' }, { questionId: task2QuestionId, content: 'b' }] };
      assert.equal((await as(cookies.an).post(`/sections/${task2Id}/submissions`, twice)).status, 400);
    });

    test('quyền xem: PUBLIC ai cũng xem; PRIVATE chỉ tác giả và admin; người khác nhận 404', async () => {
      assert.equal((await guest.get(`/submissions/${publicId}`)).status, 200);
      assert.equal((await guest.get(`/submissions/${privateId}`)).status, 404);
      assert.equal((await as(cookies.binh).get(`/submissions/${privateId}`)).status, 404);
      assert.equal((await as(cookies.an).get(`/submissions/${privateId}`)).status, 200);
      assert.equal((await as(cookies.admin).get(`/submissions/${privateId}`)).status, 200);
    });

    test('bảng tin chỉ có bài PUBLIC; lịch sử của tác giả có cả PRIVATE; danh mục đếm đúng', async () => {
      const feed = await guest.get(`/submissions?sectionId=${task2Id}`);
      const feedIds = feed.body.items.map((item: { id: string }) => item.id);
      assert.ok(feedIds.includes(publicId));
      assert.ok(!feedIds.includes(privateId));
      assert.ok(feed.body.items[0].excerpt.startsWith('In recent years'));

      const mine = await as(cookies.an).get('/me/submissions');
      assert.equal(mine.body.total, 2);

      const card = (await as(cookies.an).get('/sections?done=true')).body.items;
      assert.equal(card.length, 1);
      assert.equal(card[0].id, task2Id);
      assert.equal(card[0].publicSubmissionCount, 1);
      assert.equal(card[0].mySubmissionCount, 2);
    });

    test('sửa bài: tác giả → 200, có editedAt, đếm lại từ; người khác → 403 hoặc 404', async () => {
      const edited = await as(cookies.an).patch(`/submissions/${publicId}`, { answers: [{ questionId: task2QuestionId, content: 'Short answer now' }] });
      assert.equal(edited.status, 200);
      assert.equal(edited.body.wordCount, 3);
      assert.ok(edited.body.editedAt);

      assert.equal((await as(cookies.binh).patch(`/submissions/${publicId}`, { answers: [{ questionId: task2QuestionId, content: 'x' }] })).status, 403);
      assert.equal((await as(cookies.binh).patch(`/submissions/${privateId}`, { answers: [{ questionId: task2QuestionId, content: 'x' }] })).status, 404);
    });

    test('đổi chế độ hiển thị: sang PRIVATE thì biến khỏi bảng tin', async () => {
      const changed = await as(cookies.an).put(`/submissions/${publicId}/visibility`, { visibility: 'PRIVATE' });
      assert.equal(changed.body.visibility, 'PRIVATE');
      assert.equal((await guest.get(`/submissions/${publicId}`)).status, 404);

      await as(cookies.an).put(`/submissions/${publicId}/visibility`, { visibility: 'PUBLIC' });
    });

    test('xóa: 204; mở bằng link thấy deleted, không có nội dung, không có tác giả; thao tác tiếp → 409', async () => {
      assert.equal((await as(cookies.an).delete(`/submissions/${publicId}`)).status, 204);

      const gone = await guest.get(`/submissions/${publicId}`);
      assert.equal(gone.status, 200);
      assert.equal(gone.body.deleted, true);
      assert.deepEqual(gone.body.answers, []);
      assert.equal(gone.body.author, null);

      assert.equal(errorCode(await as(cookies.an).delete(`/submissions/${publicId}`)), 'CONTENT_DELETED');
      assert.equal((await as(cookies.an).get('/me/submissions')).body.total, 1);
      assert.ok(!(await guest.get('/submissions')).body.items.some((item: { id: string }) => item.id === publicId));
    });

    test('bài trong section bị lưu trữ: không sửa được (409) nhưng vẫn đổi chế độ hiển thị được', async () => {
      const id = (await as(cookies.binh).post(`/sections/${task2Id}/submissions`, essay(task2QuestionId))).body.id;
      await prisma.forumSection.update({ where: { id: task2Id }, data: { status: 'INACTIVE' } });

      assert.equal(errorCode(await as(cookies.binh).patch(`/submissions/${id}`, { answers: [{ questionId: task2QuestionId, content: 'x' }] })), 'SECTION_ARCHIVED');
      assert.equal((await as(cookies.binh).put(`/submissions/${id}/visibility`, { visibility: 'PRIVATE' })).status, 200);

      await prisma.forumSection.update({ where: { id: task2Id }, data: { status: 'ACTIVE' } });
    });
  });

  describe('Idempotency-Key khi nộp lại sau timeout', () => {
    const submit = (section: string, body: object, key?: string) => {
      const call = request(app).post(`${base}/sections/${section}/submissions`).set('Cookie', cookies.an).set('Origin', origin);
      return (key ? call.set('Idempotency-Key', key) : call).send(body);
    };

    test('cùng key → trả bài đã tạo (200), không tạo thêm; không gửi key thì mỗi lần là một bài mới', async () => {
      const key = randomUUID();
      const first = await submit(task2Id, essay(task2QuestionId), key);
      assert.equal(first.status, 201);

      const retry = await submit(task2Id, essay(task2QuestionId, 'A different text sent by mistake.'), key);
      assert.equal(retry.status, 200);
      assert.equal(retry.body.id, first.body.id);
      assert.equal(retry.body.answers[0].content, first.body.answers[0].content);

      const a = await submit(task2Id, essay(task2QuestionId));
      const b = await submit(task2Id, essay(task2QuestionId));
      assert.equal(a.status, 201);
      assert.notEqual(a.body.id, b.body.id);
    });

    test('dùng lại key cho section khác → 409 IDEMPOTENCY_KEY_REUSED', async () => {
      const key = randomUUID();
      assert.equal((await submit(task2Id, essay(task2QuestionId), key)).status, 201);

      const other = await publishedSection({ skill: 'WRITING', part: 2, category: 'DISCUSSION', title: 'Another task' });
      const reused = await submit(other.id, essay(other.questionId), key);
      assert.equal(reused.status, 409);
      assert.equal(errorCode(reused), 'IDEMPOTENCY_KEY_REUSED');
    });
  });
}
