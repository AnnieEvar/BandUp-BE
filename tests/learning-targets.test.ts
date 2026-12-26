import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('learning targets integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }, { createAccessToken }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
  ]);

  const origin = 'http://localhost:3000';
  const emails = ['lt-student@example.test', 'lt-teacher@example.test', 'lt-admin@example.test'];
  const cookies = { student: '', teacher: '', admin: '' };
  const path = '/api/v1/users/me/learning-targets';
  const empty = { overall: null, listening: null, reading: null, writing: null, speaking: null };

  const save = (body: object, cookie = cookies.student) => request(app).put(path).set('Cookie', cookie).set('Origin', origin).send(body);
  const read = (cookie = cookies.student) => request(app).get(path).set('Cookie', cookie);

  const vietnamDate = (daysFromToday: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() + daysFromToday * 86_400_000));

  before(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    const student = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x' } });
    const teacher = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x', role: 'TEACHER' } });
    const admin = await prisma.user.create({ data: { email: emails[2], passwordHash: 'x', role: 'ADMIN' } });
    cookies.student = `bandup_access=${await createAccessToken(student.id)}`;
    cookies.teacher = `bandup_access=${await createAccessToken(teacher.id)}`;
    cookies.admin = `bandup_access=${await createAccessToken(admin.id)}`;
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  test('before the first save every target is null', async () => {
    const response = await read();
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { bands: empty, examDate: null, updatedAt: null });
  });

  test('a save replaces every target', async () => {
    const examDate = vietnamDate(80);
    const bands = { overall: 7, listening: 7.5, reading: 7.5, writing: 6.5, speaking: 6.5 };
    const saved = await save({ bands, examDate });
    assert.equal(saved.status, 200);
    assert.deepEqual([saved.body.bands, saved.body.examDate], [bands, examDate]);
    assert.ok(saved.body.updatedAt);
    assert.deepEqual((await read()).body.bands, bands);

    const onlyOverall = await save({ bands: { overall: 8 } });
    assert.deepEqual([onlyOverall.body.bands, onlyOverall.body.examDate], [{ ...empty, overall: 8 }, null]);
  });

  test('bands are 0–9 in steps of 0.5', async () => {
    for (const overall of [9.5, 6.3, -1]) {
      const response = await save({ bands: { overall } });
      assert.equal(response.status, 400, `overall ${overall}`);
    }
    assert.equal((await save({ bands: { overall: 0, speaking: 9 } })).status, 200);
    assert.equal((await save({ bands: {}, goal: 'x' })).status, 400);
  });

  test('the exam date is a real date from today on, Vietnam time', async () => {
    for (const examDate of ['2027-02-30', '27-03-2027', vietnamDate(-1)]) {
      const response = await save({ bands: {}, examDate });
      assert.equal(response.status, 400, examDate);
    }
    const today = await save({ bands: {}, examDate: vietnamDate(0) });
    assert.equal(today.status, 200);
    assert.equal(today.body.examDate, vietnamDate(0));
  });

  test('only students have learning targets', async () => {
    assert.equal((await read(cookies.teacher)).status, 403);
    assert.equal((await save({ bands: {} }, cookies.admin)).status, 403);
    assert.equal((await request(app).get(path)).status, 401);
  });
}
