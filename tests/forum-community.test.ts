import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('forum community integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.JWT_REFRESH_SECRET ??= 'refresh-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }, { createAccessToken }, { perUserLimit }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
    import('../src/middlewares/per-user-rate-limit.middleware.js'),
  ]);

  const base = '/api/v1/forum';
  const origin = 'http://localhost:3000';
  const emails = ['cm-an@example.test', 'cm-binh@example.test', 'cm-noname@example.test', 'cm-admin@example.test'];
  const cookies = { an: '', binh: '', noName: '', admin: '' };
  let sectionId = '';
  let questionId = '';
  let postId = '';
  let answerId = '';
  let privateId = '';
  let otherPostId = '';

  const as = (cookie: string) => ({
    get: (path: string) => request(app).get(base + path).set('Cookie', cookie),
    post: (path: string, body: object) => request(app).post(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    put: (path: string) => request(app).put(base + path).set('Cookie', cookie).set('Origin', origin),
    patch: (path: string, body: object) => request(app).patch(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    delete: (path: string) => request(app).delete(base + path).set('Cookie', cookie).set('Origin', origin),
  });
  const guest = request(app);
  const errorCode = (response: request.Response) => response.body.error?.code;

  // Replies point at their parent with RESTRICT, so delete from the leaves up.
  async function deleteAllComments() {
    while ((await prisma.comment.count()) > 0) {
      await prisma.comment.deleteMany({ where: { replies: { none: {} } } });
    }
  }

  async function cleanUp() {
    await prisma.vote.deleteMany();
    await deleteAllComments();
    await prisma.submissionAnswer.deleteMany();
    await prisma.submission.deleteMany();
    await prisma.forumSection.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  }

  before(async () => {
    await cleanUp();
    const an = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x', displayName: 'An' } });
    const binh = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x', displayName: 'Binh' } });
    const noName = await prisma.user.create({ data: { email: emails[2], passwordHash: 'x' } });
    const admin = await prisma.user.create({ data: { email: emails[3], passwordHash: 'x', role: 'ADMIN' } });
    cookies.an = `bandup_access=${await createAccessToken(an.id)}`;
    cookies.binh = `bandup_access=${await createAccessToken(binh.id)}`;
    cookies.noName = `bandup_access=${await createAccessToken(noName.id)}`;
    cookies.admin = `bandup_access=${await createAccessToken(admin.id)}`;

    const section = await prisma.forumSection.create({
      data: {
        skill: 'WRITING', part: 2, category: 'DISCUSSION', title: 'Community', status: 'ACTIVE', publishedAt: new Date(),
        questions: { create: [{ questionOrder: 1, content: 'Discuss both views.' }] },
      },
      select: { id: true, questions: { select: { id: true } } },
    });
    sectionId = section.id;
    questionId = section.questions[0].id;

    const submit = (cookie: string, visibility: string) =>
      as(cookie).post(`/sections/${sectionId}/submissions`, { visibility, durationSeconds: 60, answers: [{ questionId, content: 'An essay.' }] });
    const post = (await submit(cookies.an, 'PUBLIC')).body;
    postId = post.id;
    answerId = post.answers[0].id;
    privateId = (await submit(cookies.an, 'PRIVATE')).body.id;
    otherPostId = (await submit(cookies.binh, 'PUBLIC')).body.id;
  });

  after(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  describe('bình luận', () => {
    let rootId = '';

    test('khách xem được danh sách bình luận của bài PUBLIC; bài PRIVATE → 404', async () => {
      assert.deepEqual((await guest.get(`${base}/submissions/${postId}/comments`)).body, { items: [] });
      assert.equal((await guest.get(`${base}/submissions/${privateId}/comments`)).status, 404);
    });

    test('bình luận, gắn vào câu trả lời, trả lời bình luận → 201', async () => {
      const root = await as(cookies.binh).post(`/submissions/${postId}/comments`, { content: 'Clear overview.' });
      assert.equal(root.status, 201);
      assert.equal(root.body.author.displayName, 'Binh');
      rootId = root.body.id;

      const onAnswer = await as(cookies.binh).post(`/submissions/${postId}/comments`, { content: 'This paragraph is long.', answerId });
      assert.equal(onAnswer.body.answerId, answerId);

      const reply = await as(cookies.an).post(`/submissions/${postId}/comments`, { content: 'Thanks!', parentId: rootId });
      assert.equal(reply.body.parentId, rootId);

      const list = await guest.get(`${base}/submissions/${postId}/comments`);
      assert.equal(list.body.items.length, 3);
      assert.equal((await guest.get(`${base}/submissions/${postId}`)).body.commentCount, 3);
    });

    test('vừa parentId vừa answerId, parentId hoặc answerId của bài khác → 400', async () => {
      assert.equal((await as(cookies.binh).post(`/submissions/${postId}/comments`, { content: 'x', parentId: rootId, answerId })).status, 400);
      assert.equal((await as(cookies.binh).post(`/submissions/${otherPostId}/comments`, { content: 'x', parentId: rootId })).status, 400);
      assert.equal((await as(cookies.an).post(`/submissions/${otherPostId}/comments`, { content: 'x', answerId })).status, 400);
    });

    test('admin → 403; chưa đặt tên → 422; khách → 401; bài không xem được → 404', async () => {
      assert.equal((await as(cookies.admin).post(`/submissions/${postId}/comments`, { content: 'x' })).status, 403);
      assert.equal(errorCode(await as(cookies.noName).post(`/submissions/${postId}/comments`, { content: 'x' })), 'DISPLAY_NAME_REQUIRED');
      assert.equal((await guest.post(`${base}/submissions/${postId}/comments`).set('Origin', origin).send({ content: 'x' })).status, 401);
      assert.equal((await as(cookies.binh).post(`/submissions/${privateId}/comments`, { content: 'x' })).status, 404);
    });

    test('sửa: tác giả → 200 có editedAt; người khác → 403', async () => {
      const edited = await as(cookies.binh).patch(`/comments/${rootId}`, { content: 'Very clear overview.' });
      assert.equal(edited.status, 200);
      assert.ok(edited.body.editedAt);
      assert.equal((await as(cookies.an).patch(`/comments/${rootId}`, { content: 'x' })).status, 403);
    });

    test('xóa: 204, vẫn nằm trong cây nhưng không còn nội dung; trả lời hoặc sửa tiếp → 409', async () => {
      assert.equal((await as(cookies.binh).delete(`/comments/${rootId}`)).status, 204);

      const deleted = (await guest.get(`${base}/submissions/${postId}/comments`)).body.items.find((item: { id: string }) => item.id === rootId);
      assert.equal(deleted.deleted, true);
      assert.equal(deleted.content, null);
      assert.equal(deleted.author, null);

      assert.equal(errorCode(await as(cookies.an).post(`/submissions/${postId}/comments`, { content: 'x', parentId: rootId })), 'CONTENT_DELETED');
      assert.equal(errorCode(await as(cookies.binh).patch(`/comments/${rootId}`, { content: 'x' })), 'CONTENT_DELETED');
      assert.equal((await guest.get(`${base}/submissions/${postId}`)).body.commentCount, 2);
    });
  });

  describe('vote', () => {
    test('upvote bài: lặp lại vẫn là 1; bỏ vote → 0; bỏ lần nữa vẫn 0', async () => {
      assert.deepEqual((await as(cookies.binh).put(`/submissions/${postId}/vote`)).body, { upvotes: 1, myVote: true });
      assert.deepEqual((await as(cookies.binh).put(`/submissions/${postId}/vote`)).body, { upvotes: 1, myVote: true });

      const feed = (await as(cookies.binh).get('/submissions')).body.items.find((item: { id: string }) => item.id === postId);
      assert.equal(feed.upvotes, 1);
      assert.equal(feed.myVote, true);

      assert.deepEqual((await as(cookies.binh).delete(`/submissions/${postId}/vote`)).body, { upvotes: 0, myVote: false });
      assert.deepEqual((await as(cookies.binh).delete(`/submissions/${postId}/vote`)).body, { upvotes: 0, myVote: false });
    });

    test('vote bài hoặc bình luận của chính mình → 403; admin → 403', async () => {
      assert.equal((await as(cookies.an).put(`/submissions/${postId}/vote`)).status, 403);
      assert.equal((await as(cookies.admin).put(`/submissions/${postId}/vote`)).status, 403);

      const mine = (await as(cookies.binh).post(`/submissions/${postId}/comments`, { content: 'Mine' })).body.id;
      assert.equal((await as(cookies.binh).put(`/comments/${mine}/vote`)).status, 403);
      assert.deepEqual((await as(cookies.an).put(`/comments/${mine}/vote`)).body, { upvotes: 1, myVote: true });
    });

    test('sort=top xếp bài nhiều vote lên trước', async () => {
      await as(cookies.an).put(`/submissions/${otherPostId}/vote`);
      const top = (await guest.get(`${base}/submissions?sort=top`)).body.items;
      assert.equal(top[0].id, otherPostId);
    });
  });

  describe('section lưu trữ', () => {
    test('bình luận và vote → 409 SECTION_ARCHIVED; xóa bình luận vẫn được', async () => {
      const commentId = (await as(cookies.binh).post(`/submissions/${postId}/comments`, { content: 'Before archive' })).body.id;
      await prisma.forumSection.update({ where: { id: sectionId }, data: { status: 'INACTIVE' } });

      assert.equal(errorCode(await as(cookies.binh).post(`/submissions/${postId}/comments`, { content: 'x' })), 'SECTION_ARCHIVED');
      assert.equal(errorCode(await as(cookies.binh).put(`/submissions/${postId}/vote`)), 'SECTION_ARCHIVED');
      assert.equal(errorCode(await as(cookies.binh).patch(`/comments/${commentId}`, { content: 'x' })), 'SECTION_ARCHIVED');
      assert.equal((await as(cookies.binh).delete(`/comments/${commentId}`)).status, 204);

      await prisma.forumSection.update({ where: { id: sectionId }, data: { status: 'ACTIVE' } });
    });
  });

  test('rate limit đếm theo tài khoản: lần thứ 3 → 429, tài khoản khác không bị ảnh hưởng', async () => {
    const limited = express();
    limited.use((req, res, next) => {
      res.locals.authUserId = req.get('X-User');
      next();
    });
    limited.post('/', perUserLimit(2, true), (_req, res) => {
      res.json({ ok: true });
    });

    assert.equal((await request(limited).post('/').set('X-User', 'a')).status, 200);
    assert.equal((await request(limited).post('/').set('X-User', 'a')).status, 200);
    const third = await request(limited).post('/').set('X-User', 'a');
    assert.equal(third.status, 429);
    assert.equal(third.body.error.code, 'RATE_LIMITED');
    assert.equal((await request(limited).post('/').set('X-User', 'b')).status, 200);
  });
}
