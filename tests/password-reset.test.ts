/*
 * Integration test cho quên mật khẩu, chạy trên PostgreSQL THẬT và một mailer giả trong bộ nhớ.
 * Chạy: đặt TEST_DATABASE_URL rồi `npm test`.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import request from 'supertest';
import * as argon2 from 'argon2';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('password reset integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';
  process.env.APP_URL = 'https://app.bandup.test';

  const [{ app }, { prisma }, { useMailerForTests, MemoryMailer }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/shared/mail/mailer.js'),
  ]);

  const origin = 'http://localhost:3000';
  const emails = ['reset-student@example.test', 'reset-blocked@example.test'];
  const password = 'old-password-1';
  let mailbox = new MemoryMailer();

  const post = (path: string, body: object) => request(app).post(`/api/v1/auth${path}`).set('Origin', origin).send(body);
  const askReset = (email: string) => post('/password-reset', { email });
  const confirm = (token: string, newPassword = 'new-password-1') => post('/password-reset/confirm', { token, newPassword });

  async function waitForMail(count: number) {
    for (let tries = 0; tries < 100 && mailbox.sent.length < count; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(mailbox.sent.length, count);
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

  function tokenOf(mailIndex: number) {
    const match = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(mailbox.sent[mailIndex].text);
    assert.ok(match, 'the email contains the link');
    return match[1];
  }

  before(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    const passwordHash = await argon2.hash(password);
    await prisma.user.create({ data: { email: emails[0], passwordHash } });
    await prisma.user.create({ data: { email: emails[1], passwordHash, status: 'DEACTIVATED' } });
  });

  beforeEach(async () => {
    mailbox = new MemoryMailer();
    useMailerForTests(mailbox);
    await prisma.passwordResetToken.deleteMany({ where: { user: { email: { in: emails } } } });
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  describe('xin link đặt lại mật khẩu', () => {
    test('email có tài khoản → 202, một thư chứa link tới APP_URL, DB chỉ lưu hash', async () => {
      const response = await askReset('  RESET-Student@example.test ');
      assert.equal(response.status, 202);

      await waitForMail(1);
      const [mail] = mailbox.sent;
      assert.equal(mail.to, emails[0]);
      assert.match(mail.text, /^https:\/\/app\.bandup\.test\/reset-password\?token=/m);
      assert.match(mail.html, /30 phút/);

      const token = tokenOf(0);
      const stored = await prisma.passwordResetToken.findFirstOrThrow({ where: { user: { email: emails[0] } } });
      assert.notEqual(stored.tokenHash, token);
      assert.ok(stored.expiresAt.getTime() - Date.now() > 29 * 60_000);
    });

    test('email lạ, tài khoản bị khóa → cùng 202, không gửi thư', async () => {
      const unknown = await askReset('nobody@example.test');
      const blocked = await askReset(emails[1]);
      assert.equal(unknown.status, 202);
      assert.deepEqual(blocked.body, unknown.body);

      await settle();
      assert.equal(mailbox.sent.length, 0);
    });

    test('xin lại trong 5 phút → vẫn 202 nhưng không gửi thêm; quá 5 phút thì link cũ hết hiệu lực', async () => {
      await askReset(emails[0]);
      await waitForMail(1);
      const first = tokenOf(0);

      await askReset(emails[0]);
      await settle();
      assert.equal(mailbox.sent.length, 1);

      await prisma.passwordResetToken.updateMany({ where: { user: { email: emails[0] } }, data: { createdAt: new Date(Date.now() - 6 * 60_000) } });
      await askReset(emails[0]);
      await waitForMail(2);

      assert.equal((await confirm(first)).status, 400, 'link cũ bị thay');
    });

    test('email sai định dạng → 400', async () => {
      assert.equal((await askReset('not-an-email')).status, 400);
    });

    test('gửi thư lỗi → người dùng vẫn nhận 202, token bị xóa để xin lại được ngay', async () => {
      const originalError = console.error;
      console.error = () => {};
      useMailerForTests({ send: () => Promise.reject(new Error('Brevo is down')) });
      try {
        assert.equal((await askReset(emails[0])).status, 202);
        await settle();
        assert.equal(await prisma.passwordResetToken.count({ where: { user: { email: emails[0] } } }), 0);
      } finally {
        console.error = originalError;
      }
    });
  });

  describe('đặt mật khẩu mới', () => {
    test('đúng token → 204, đăng nhập bằng mật khẩu mới, mật khẩu cũ hết dùng, mọi phiên bị thu hồi', async () => {
      const before = await post('/login', { email: emails[0], password });
      assert.equal(before.status, 200);
      const refreshCookie = (before.headers['set-cookie'] as unknown as string[]).find((value) => value.startsWith('bandup_refresh='))!.split(';')[0];

      await askReset(emails[0]);
      await waitForMail(1);
      assert.equal((await confirm(tokenOf(0), 'brand-new-pass')).status, 204);

      assert.equal((await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', refreshCookie)).status, 401);
      assert.equal((await post('/login', { email: emails[0], password })).status, 401);
      assert.equal((await post('/login', { email: emails[0], password: 'brand-new-pass' })).status, 200);

      await prisma.user.update({ where: { email: emails[0] }, data: { passwordHash: await argon2.hash(password) } });
    });

    test('token dùng lần hai, token lạ, token hết hạn → 400 RESET_TOKEN_INVALID', async () => {
      await askReset(emails[0]);
      await waitForMail(1);
      const token = tokenOf(0);

      assert.equal((await confirm(token)).status, 204);
      const reused = await confirm(token);
      assert.equal(reused.status, 400);
      assert.equal(reused.body.error.code, 'RESET_TOKEN_INVALID');
      assert.equal((await confirm('not-a-real-token')).body.error.code, 'RESET_TOKEN_INVALID');

      await prisma.passwordResetToken.deleteMany({ where: { user: { email: emails[0] } } });
      await askReset(emails[0]);
      await waitForMail(2);
      await prisma.passwordResetToken.updateMany({ where: { user: { email: emails[0] } }, data: { expiresAt: new Date(Date.now() - 1000) } });
      assert.equal((await confirm(tokenOf(1))).body.error.code, 'RESET_TOKEN_INVALID');

      await prisma.user.update({ where: { email: emails[0] }, data: { passwordHash: await argon2.hash(password) } });
    });

    test('mật khẩu mới quá ngắn → 400 trước khi đụng tới token; tài khoản bị khóa sau khi nhận link → 400', async () => {
      await askReset(emails[0]);
      await waitForMail(1);
      const token = tokenOf(0);

      const short = await confirm(token, 'short');
      assert.equal(short.status, 400);
      assert.equal(short.body.error.code, 'VALIDATION_FAILED');

      await prisma.user.update({ where: { email: emails[0] }, data: { status: 'DEACTIVATED' } });
      assert.equal((await confirm(token)).body.error.code, 'RESET_TOKEN_INVALID');
      await prisma.user.update({ where: { email: emails[0] }, data: { status: 'ACTIVE' } });
    });
  });
}
