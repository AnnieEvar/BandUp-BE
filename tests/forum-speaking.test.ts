import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('forum speaking integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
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

  const publicFiles = new MemoryObjectStorage();
  const privateFiles = new MemoryObjectStorage('https://private.test');
  const origin = 'http://localhost:3000';
  const emails = ['sp-an@example.test', 'sp-binh@example.test', 'sp-admin@example.test'];
  const cookies = { an: '', binh: '', admin: '' };
  let anId = '';
  let binhId = '';
  let sectionId = '';
  let questionIds: string[] = [];

  const post = (path: string, body: object, cookie: string) =>
    request(app).post(`/api/v1${path}`).set('Cookie', cookie).set('Origin', origin).send(body);
  const get = (path: string, cookie?: string) => {
    const call = request(app).get(`/api/v1${path}`);
    return cookie ? call.set('Cookie', cookie) : call;
  };
  const errorCode = (response: request.Response) => response.body.error?.code;

  async function uploadRecordings(cookie: string, count: number, store = true) {
    const files = Array.from({ length: count }, () => ({ contentType: 'audio/webm', size: 150_000 }));
    const response = await post('/uploads/speaking', { files }, cookie);
    const keys: string[] = response.body.files.map((file: { key: string }) => file.key);
    if (store) keys.forEach((key) => privateFiles.put(key, 150_000, 'audio/webm'));
    return keys;
  }

  const speakingBody = (keys: string[], ids = questionIds) => ({
    visibility: 'PUBLIC',
    durationSeconds: 300,
    answers: ids.map((questionId, index) => ({ questionId, audioKey: keys[index], durationSeconds: 20 + index, transcript: `Answer ${index + 1}` })),
  });

  async function cleanUp() {
    await prisma.grading.deleteMany();

    await prisma.vote.deleteMany();
    while ((await prisma.comment.count()) > 0) await prisma.comment.deleteMany({ where: { replies: { none: {} } } });
    await prisma.submissionAnswer.deleteMany();
    await prisma.submission.deleteMany();
    await prisma.forumSection.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  }

  before(async () => {
    useStorageForTests(publicFiles, privateFiles);
    await cleanUp();
    const an = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x', displayName: 'An' } });
    const binh = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x', displayName: 'Binh' } });
    const admin = await prisma.user.create({ data: { email: emails[2], passwordHash: 'x', role: 'ADMIN' } });
    anId = an.id;
    binhId = binh.id;
    cookies.an = `bandup_access=${await createAccessToken(an.id)}`;
    cookies.binh = `bandup_access=${await createAccessToken(binh.id)}`;
    cookies.admin = `bandup_access=${await createAccessToken(admin.id)}`;

    const section = await prisma.forumSection.create({
      data: {
        skill: 'SPEAKING', part: 1, title: 'Your hometown', status: 'ACTIVE', publishedAt: new Date(),
        questions: {
          create: [
            { questionOrder: 1, content: 'Where is your hometown?', examinerAudioUrl: 'https://storage.test/audio/q1.mp3', timeLimitSeconds: 35 },
            { questionOrder: 2, content: 'Do you like it?', examinerAudioUrl: 'https://storage.test/audio/q2.mp3', timeLimitSeconds: 35 },
          ],
        },
      },
      select: { id: true, questions: { orderBy: { questionOrder: 'asc' }, select: { id: true } } },
    });
    sectionId = section.id;
    questionIds = section.questions.map((question) => question.id);
  });

  after(async () => {
    useStorageForTests(null);
    await cleanUp();
    await prisma.$disconnect();
  });

  describe('MD-02: xin URL upload ghi âm', () => {
    test('học viên → 201, key nằm trong thư mục của chính mình, có header phải gửi', async () => {
      const response = await post('/uploads/speaking', { files: [{ contentType: 'audio/webm', size: 1000 }, { contentType: 'audio/mp4', size: 1000 }] }, cookies.an);

      assert.equal(response.status, 201);
      assert.equal(response.body.files.length, 2);
      assert.match(response.body.files[0].key, new RegExp(`^speaking/${anId}/[0-9a-f-]{36}\\.webm$`));
      assert.match(response.body.files[1].key, /\.m4a$/);
      assert.deepEqual(response.body.files[0].headers, { 'Content-Type': 'audio/webm' });
    });

    test('sai loại file, quá 3 MB, quá 30 file → 400; admin → 403', async () => {
      assert.equal((await post('/uploads/speaking', { files: [{ contentType: 'audio/wav', size: 1000 }] }, cookies.an)).status, 400);
      assert.equal((await post('/uploads/speaking', { files: [{ contentType: 'audio/webm', size: 3 * 1024 * 1024 + 1 }] }, cookies.an)).status, 400);
      const many = Array.from({ length: 31 }, () => ({ contentType: 'audio/webm', size: 1000 }));
      assert.equal((await post('/uploads/speaking', { files: many }, cookies.an)).status, 400);
      assert.equal((await post('/uploads/speaking', { files: [{ contentType: 'audio/webm', size: 1000 }] }, cookies.admin)).status, 403);
    });

    test('chưa cấu hình bucket private → 503', async () => {
      useStorageForTests(publicFiles, null);
      const response = await post('/uploads/speaking', { files: [{ contentType: 'audio/webm', size: 1000 }] }, cookies.an);
      useStorageForTests(publicFiles, privateFiles);

      assert.equal(response.status, 503);
      assert.equal(errorCode(response), 'STORAGE_NOT_CONFIGURED');
    });
  });

  describe('FO-03: nộp bài Speaking', () => {
    let submissionId = '';
    let usedKeys: string[] = [];

    test('trả lời đủ câu → 201; bản chép lời lưu ở content; tác giả có link nghe', async () => {
      usedKeys = await uploadRecordings(cookies.an, 2);
      const response = await post(`/forum/sections/${sectionId}/submissions`, speakingBody(usedKeys), cookies.an);

      assert.equal(response.status, 201);
      submissionId = response.body.id;
      assert.equal(response.body.wordCount, null);
      assert.equal(response.body.answers[0].content, 'Answer 1');
      assert.equal(response.body.answers[1].durationSeconds, 21);
      assert.equal(response.body.answers[0].audioUrl, `https://private.test/download/${usedKeys[0]}`);
      assert.equal(response.body.permissions.canEdit, false);
    });

    test('khách đọc được bài nhưng không có link nghe; người đã đăng nhập thì có', async () => {
      const asGuest = await get(`/forum/submissions/${submissionId}`);
      assert.equal(asGuest.status, 200);
      assert.ok(asGuest.body.answers.every((answer: { audioUrl: string | null }) => answer.audioUrl === null));

      const asBinh = await get(`/forum/submissions/${submissionId}`, cookies.binh);
      assert.ok(asBinh.body.answers.every((answer: { audioUrl: string | null }) => answer.audioUrl !== null));

      const feed = (await get(`/forum/submissions?sectionId=${sectionId}`)).body.items[0];
      assert.equal(feed.excerpt, null);
    });

    test('dùng lại key đã thuộc bài khác → 409 AUDIO_ALREADY_USED', async () => {
      const response = await post(`/forum/sections/${sectionId}/submissions`, speakingBody(usedKeys), cookies.an);
      assert.equal(errorCode(response), 'AUDIO_ALREADY_USED');
    });

    test('thiếu câu, cùng một key cho hai câu, gửi content thay vì ghi âm → 400', async () => {
      const keys = await uploadRecordings(cookies.an, 2);
      assert.equal((await post(`/forum/sections/${sectionId}/submissions`, speakingBody(keys.slice(0, 1), questionIds.slice(0, 1)), cookies.an)).status, 400);
      assert.equal((await post(`/forum/sections/${sectionId}/submissions`, speakingBody([keys[0], keys[0]]), cookies.an)).status, 400);

      const asText = { visibility: 'PUBLIC', durationSeconds: 60, answers: questionIds.map((questionId) => ({ questionId, content: 'text' })) };
      assert.equal((await post(`/forum/sections/${sectionId}/submissions`, asText, cookies.an)).status, 400);
    });

    test('key của người khác → 400; key chưa upload hoặc sai loại file → 422 MEDIA_INVALID', async () => {
      const binhKeys = await uploadRecordings(cookies.binh, 2);
      const stolen = await post(`/forum/sections/${sectionId}/submissions`, speakingBody(binhKeys), cookies.an);
      assert.equal(stolen.status, 400);
      assert.ok(binhKeys[0].startsWith(`speaking/${binhId}/`));

      const notUploaded = await uploadRecordings(cookies.an, 2, false);
      assert.equal(errorCode(await post(`/forum/sections/${sectionId}/submissions`, speakingBody(notUploaded), cookies.an)), 'MEDIA_INVALID');

      const wrongType = await uploadRecordings(cookies.an, 2, false);
      wrongType.forEach((key) => privateFiles.put(key, 1000, 'text/plain'));
      const response = await post(`/forum/sections/${sectionId}/submissions`, speakingBody(wrongType), cookies.an);
      assert.equal(errorCode(response), 'MEDIA_INVALID');
      assert.equal(response.body.error.details[0].path, 'answers.0.audioKey');
    });

    test('sửa bài Speaking → 422 NOT_EDITABLE', async () => {
      const response = await request(app)
        .patch(`/api/v1/forum/submissions/${submissionId}`)
        .set('Cookie', cookies.an)
        .set('Origin', origin)
        .send({ answers: [{ questionId: questionIds[0], content: 'x' }] });
      assert.equal(errorCode(response), 'NOT_EDITABLE');
    });

    test('bucket private mất cấu hình lúc đọc → trang vẫn mở, chỉ không có link nghe', async () => {
      useStorageForTests(publicFiles, null);
      const response = await get(`/forum/submissions/${submissionId}`, cookies.an);
      useStorageForTests(publicFiles, privateFiles);

      assert.equal(response.status, 200);
      assert.equal(response.body.answers[0].audioUrl, null);
    });

    test('xóa bài → không còn câu trả lời nào, không còn link nghe', async () => {
      await request(app).delete(`/api/v1/forum/submissions/${submissionId}`).set('Cookie', cookies.an).set('Origin', origin);
      const response = await get(`/forum/submissions/${submissionId}`, cookies.an);
      assert.equal(response.body.deleted, true);
      assert.deepEqual(response.body.answers, []);
    });
  });

  describe('Idempotency-Key khi nộp lại sau timeout', () => {
    const submit = (body: object, key: string, cookie = cookies.an) =>
      request(app).post(`/api/v1/forum/sections/${sectionId}/submissions`)
        .set('Cookie', cookie).set('Origin', origin).set('Idempotency-Key', key).send(body);

    test('gửi lại cùng key và cùng file ghi âm → 200 với đúng bài cũ, không tạo bài thứ hai', async () => {
      const key = randomUUID();
      const body = speakingBody(await uploadRecordings(cookies.an, 2));

      const first = await submit(body, key);
      assert.equal(first.status, 201);
      const retry = await submit(body, key);
      assert.equal(retry.status, 200);
      assert.equal(retry.body.id, first.body.id);
      assert.equal(await prisma.submission.count({ where: { idempotencyKey: key } }), 1);
    });

    test('key giống nhau của hai học viên khác nhau không đụng nhau; key không phải UUID → 400', async () => {
      const key = randomUUID();
      const an = await submit(speakingBody(await uploadRecordings(cookies.an, 2)), key);
      const binh = await submit(speakingBody(await uploadRecordings(cookies.binh, 2)), key, cookies.binh);
      assert.equal(an.status, 201);
      assert.equal(binh.status, 201);
      assert.notEqual(an.body.id, binh.body.id);

      const bad = await submit(speakingBody(await uploadRecordings(cookies.an, 2)), 'not-a-uuid');
      assert.equal(bad.status, 400);
    });
  });
}
