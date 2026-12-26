import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('teacher application integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';
  process.env.APP_URL = 'https://app.bandup.test';

  const [{ app }, { prisma }, { createAccessToken }, { useStorageForTests }, { MemoryObjectStorage }, { useMailerForTests, MemoryMailer }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
    import('../src/shared/storage/storage.js'),
    import('../src/shared/storage/memory-object-storage.js'),
    import('../src/shared/mail/mailer.js'),
  ]);

  const origin = 'http://localhost:3000';
  const privateFiles = new MemoryObjectStorage('https://private.test');
  const emails = ['te-lan@example.test', 'te-minh@example.test', 'te-student@example.test', 'te-admin@example.test'];
  const password = 'teacher-password-1';
  const cookies = { student: '', admin: '' };
  let mailbox = new MemoryMailer();

  const send = (method: 'post' | 'put', path: string, body: object, cookie = '') =>
    request(app)[method](`/api/v1${path}`).set('Cookie', cookie).set('Origin', origin).send(body);
  const get = (path: string, cookie: string) => request(app).get(`/api/v1${path}`).set('Cookie', cookie);
  const errorCode = (response: request.Response) => response.body.error?.code;
  const cookieOf = (login: request.Response) => (login.headers['set-cookie'] as unknown as string[]).map((value) => value.split(';')[0]).join('; ');

  async function registerAndLogin(email: string, displayName = 'Cô Lan IELTS') {
    const registered = await send('post', '/auth/register-teacher', { email, password, displayName });
    assert.equal(registered.status, 201);
    const login = await send('post', '/auth/login', { email, password });
    assert.equal(login.status, 200);
    return { id: registered.body.id as string, cookie: cookieOf(login) };
  }

  async function uploadEvidence(cookie: string, contentTypes: string[], store = true) {
    const response = await send('post', '/teacher-application/uploads', { files: contentTypes.map((contentType) => ({ contentType, size: 200_000 })) }, cookie);
    assert.equal(response.status, 201);
    const keys: string[] = response.body.files.map((file: { key: string }) => file.key);
    if (store) keys.forEach((key, index) => privateFiles.put(key, 200_000, contentTypes[index]));
    return keys;
  }

  const applicationBody = (keys: string[]) => ({
    certificateName: 'Nguyễn Thị Lan',
    introduction: 'IELTS 8.0, CELTA 2024. File 1 là TRF.',
    files: keys.map((key, index) => ({ key, name: `file-${index + 1}.pdf`, ...(index === 0 ? { kind: 'LANGUAGE_CERTIFICATE' } : {}) })),
  });

  async function waitForMail(count: number) {
    for (let tries = 0; tries < 100 && mailbox.sent.length < count; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(mailbox.sent.length, count);
  }

  before(async () => {
    useStorageForTests(null, privateFiles);
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    const student = await prisma.user.create({ data: { email: emails[2], passwordHash: 'x' } });
    const admin = await prisma.user.create({ data: { email: emails[3], passwordHash: 'x', role: 'ADMIN' } });
    cookies.student = `bandup_access=${await createAccessToken(student.id)}`;
    cookies.admin = `bandup_access=${await createAccessToken(admin.id)}`;
  });

  beforeEach(() => {
    mailbox = new MemoryMailer();
    useMailerForTests(mailbox);
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  describe('Teacher applications', () => {
    let lan = { id: '', cookie: '' };
    let firstApplicationId = '';
    let keptKey = '';

    test('a teacher signs up without cookies and starts with teacherStatus NONE', async () => {
      const registered = await send('post', '/auth/register-teacher', { email: emails[0], password, displayName: 'Cô Lan IELTS' });
      assert.equal(registered.status, 201);
      assert.equal(registered.headers['set-cookie'], undefined);
      assert.deepEqual(
        { role: registered.body.role, teacherStatus: registered.body.teacherStatus, verified: registered.body.verified },
        { role: 'TEACHER', teacherStatus: 'NONE', verified: false },
      );

      const again = await send('post', '/auth/register-teacher', { email: emails[0].toUpperCase(), password, displayName: 'Lan' });
      assert.equal(errorCode(again), 'EMAIL_TAKEN');

      const login = await send('post', '/auth/login', { email: emails[0], password });
      assert.equal(login.body.teacherStatus, 'NONE');
      lan = { id: registered.body.id, cookie: cookieOf(login) };

      const me = await get('/users/me', lan.cookie);
      assert.equal(me.body.displayName, 'Cô Lan IELTS');
      assert.equal(me.body.teacherStatus, 'NONE');
      assert.equal((await get('/teacher-application', lan.cookie)).status, 404);
    });

    test('a student cannot use the application APIs, and a teacher cannot use the admin ones', async () => {
      assert.equal((await get('/teacher-application', cookies.student)).status, 403);
      assert.equal((await send('post', '/teacher-application/uploads', { files: [{ contentType: 'application/pdf', size: 1 }] }, cookies.student)).status, 403);
      assert.equal((await get('/admin/teacher-applications', lan.cookie)).status, 403);
      assert.equal((await get('/users/me', cookies.student)).body.teacherStatus, null);
    });

    test('files must be uploaded, of an allowed type, the teacher\'s own and listed once', async () => {
      const tooMany = await send('post', '/teacher-application/uploads', { files: Array(4).fill({ contentType: 'application/pdf', size: 1 }) }, lan.cookie);
      assert.equal(tooMany.status, 400);
      const wrongType = await send('post', '/teacher-application/uploads', { files: [{ contentType: 'image/gif', size: 1 }] }, lan.cookie);
      assert.equal(wrongType.status, 400);

      const [notUploaded] = await uploadEvidence(lan.cookie, ['application/pdf'], false);
      const missing = await send('post', '/teacher-application', applicationBody([notUploaded]), lan.cookie);
      assert.equal(errorCode(missing), 'MEDIA_INVALID');

      const [tooBig] = await uploadEvidence(lan.cookie, ['application/pdf'], false);
      privateFiles.put(tooBig, 6 * 1024 * 1024, 'application/pdf');
      assert.equal(errorCode(await send('post', '/teacher-application', applicationBody([tooBig]), lan.cookie)), 'MEDIA_INVALID');

      const someoneElse = await send('post', '/teacher-application', applicationBody([`teacher-evidence/${randomUUID()}/${randomUUID()}.pdf`]), lan.cookie);
      assert.equal(someoneElse.status, 400);

      const [key] = await uploadEvidence(lan.cookie, ['application/pdf']);
      const twice = await send('post', '/teacher-application', applicationBody([key, key]), lan.cookie);
      assert.equal(twice.status, 400);
      assert.equal(twice.body.error.details[0].path, 'files.1.key');

      const noName = await send('post', '/teacher-application', { ...applicationBody([key]), certificateName: ' ' }, lan.cookie);
      assert.equal(noName.status, 400);
      assert.equal((await send('post', '/teacher-application', applicationBody([]), lan.cookie)).status, 400);
    });

    test('a teacher applies once, and kind defaults to OTHER', async () => {
      const keys = await uploadEvidence(lan.cookie, ['application/pdf', 'image/jpeg']);
      const applied = await send('post', '/teacher-application', applicationBody(keys), lan.cookie);
      assert.equal(applied.status, 201);
      assert.equal(applied.body.status, 'PENDING');
      assert.deepEqual(applied.body.files.map((file: { kind: string; contentType: string }) => [file.kind, file.contentType]), [
        ['LANGUAGE_CERTIFICATE', 'application/pdf'],
        ['OTHER', 'image/jpeg'],
      ]);
      assert.deepEqual(applied.body.history, []);
      firstApplicationId = applied.body.id;
      keptKey = keys[1];

      assert.equal((await get('/users/me', lan.cookie)).body.teacherStatus, 'PENDING');
      assert.equal(errorCode(await send('post', '/teacher-application', applicationBody(keys), lan.cookie)), 'APPLICATION_PENDING');
      const upload = await send('post', '/teacher-application/uploads', { files: [{ contentType: 'application/pdf', size: 1 }] }, lan.cookie);
      assert.equal(errorCode(upload), 'APPLICATION_PENDING');
    });

    test('the admin sees the queue oldest first and opens files with download links', async () => {
      const minh = await registerAndLogin(emails[1], 'Thầy Minh');
      const minhKeys = await uploadEvidence(minh.cookie, ['image/png']);
      assert.equal((await send('post', '/teacher-application', { ...applicationBody(minhKeys), certificateName: 'Trần Văn Minh' }, minh.cookie)).status, 201);

      const queue = await get('/admin/teacher-applications?status=PENDING', cookies.admin);
      assert.equal(queue.status, 200);
      const ours = queue.body.items.filter((item: { applicant: { email: string } }) => emails.includes(item.applicant.email));
      assert.deepEqual(ours.map((item: { applicant: { email: string } }) => item.applicant.email), [emails[0], emails[1]]);
      assert.equal(ours[0].fileCount, 2);
      assert.equal(ours[0].submissionCount, 1);

      const search = await get('/admin/teacher-applications?q=tr%E1%BA%A7n%20v%C4%83n', cookies.admin);
      assert.deepEqual(search.body.items.map((item: { certificateName: string }) => item.certificateName), ['Trần Văn Minh']);

      const detail = await get(`/admin/teacher-applications/${firstApplicationId}`, cookies.admin);
      assert.equal(detail.status, 200);
      assert.equal(detail.body.applicant.email, emails[0]);
      assert.match(detail.body.files[0].downloadUrl, /^https:\/\/private\.test\/download\/teacher-evidence\//);
      assert.equal((await get('/admin/teacher-applications/00000000-0000-4000-8000-000000000000', cookies.admin)).status, 404);
    });

    test('a rejection needs a reason, is emailed, and the teacher applies again keeping a file', async () => {
      const decision = `/admin/teacher-applications/${firstApplicationId}/decision`;
      assert.equal((await send('put', decision, { decision: 'REJECTED' }, cookies.admin)).status, 400);

      const rejected = await send('put', decision, { decision: 'REJECTED', reason: 'Ảnh TRF bị <mờ>' }, cookies.admin);
      assert.equal(rejected.status, 200);
      assert.equal(rejected.body.status, 'REJECTED');
      assert.equal(errorCode(await send('put', decision, { decision: 'APPROVED' }, cookies.admin)), 'APPLICATION_DECIDED');

      await waitForMail(1);
      assert.equal(mailbox.sent[0].to, emails[0]);
      assert.match(mailbox.sent[0].text, /Ảnh TRF bị <mờ>/);
      assert.match(mailbox.sent[0].html, /Ảnh TRF bị &lt;mờ&gt;/);
      assert.match(mailbox.sent[0].text, /https:\/\/app\.bandup\.test\/application-status/);

      const mine = await get('/teacher-application', lan.cookie);
      assert.equal(mine.body.status, 'REJECTED');
      assert.equal(mine.body.decisionReason, 'Ảnh TRF bị <mờ>');
      assert.equal((await get('/users/me', lan.cookie)).body.teacherStatus, 'REJECTED');

      const [newKey] = await uploadEvidence(lan.cookie, ['application/pdf']);
      const again = await send('post', '/teacher-application', applicationBody([newKey, keptKey]), lan.cookie);
      assert.equal(again.status, 201);
      assert.equal(again.body.status, 'PENDING');
      assert.deepEqual(again.body.history.map((item: { id: string; status: string }) => [item.id, item.status]), [[firstApplicationId, 'REJECTED']]);

      const detail = await get(`/admin/teacher-applications/${again.body.id}`, cookies.admin);
      assert.equal(detail.body.history[0].decisionReason, 'Ảnh TRF bị <mờ>');
    });

    test('approval gives the verified badge everywhere and blocks new applications', async () => {
      const mine = await get('/teacher-application', lan.cookie);
      const approved = await send('put', `/admin/teacher-applications/${mine.body.id}/decision`, { decision: 'APPROVED' }, cookies.admin);
      assert.equal(approved.status, 200);
      assert.equal(approved.body.status, 'APPROVED');
      await waitForMail(1);
      assert.match(mailbox.sent[0].subject, /đã được duyệt/);

      const me = await get('/users/me', lan.cookie);
      assert.deepEqual([me.body.teacherStatus, me.body.verified], ['APPROVED', true]);
      const login = await send('post', '/auth/login', { email: emails[0], password });
      assert.deepEqual([login.body.teacherStatus, login.body.verified], ['APPROVED', true]);

      const users = await get(`/admin/users?q=${emails[0]}`, cookies.admin);
      assert.deepEqual([users.body.items[0].teacherStatus, users.body.items[0].verified], ['APPROVED', true]);

      const keys = await send('post', '/teacher-application/uploads', { files: [{ contentType: 'application/pdf', size: 1 }] }, lan.cookie);
      assert.equal(errorCode(keys), 'ALREADY_APPROVED');
    });

    test('a deactivated teacher cannot log in, and the application stays', async () => {
      assert.equal((await send('put', `/admin/users/${lan.id}/status`, { status: 'DEACTIVATED' }, cookies.admin)).status, 200);
      assert.equal(errorCode(await send('post', '/auth/login', { email: emails[0], password })), 'ACCOUNT_DEACTIVATED');
      const list = await get('/admin/teacher-applications?status=APPROVED', cookies.admin);
      assert.ok(list.body.items.some((item: { applicant: { email: string } }) => item.applicant.email === emails[0]));
    });
  });
}
