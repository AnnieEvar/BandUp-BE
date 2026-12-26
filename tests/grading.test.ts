import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('grading integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';
  process.env.APP_URL = 'https://app.bandup.test';

  const [{ app }, { prisma }, { createAccessToken }, { useMailerForTests, MemoryMailer }, { overallBandOf }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
    import('../src/shared/mail/mailer.js'),
    import('../src/modules/forum/domain/grading.service.js'),
  ]);

  const origin = 'http://localhost:3000';
  const hour = 3_600_000;
  const voterEmails = Array.from({ length: 10 }, (_, index) => `gr-voter-${index}@example.test`);
  const emails = ['gr-an@example.test', 'gr-binh@example.test', 'gr-lan@example.test', 'gr-minh@example.test', 'gr-hoa@example.test', 'gr-admin@example.test', ...voterEmails];
  const cookies = { an: '', binh: '', lan: '', minh: '', hoa: '', admin: '' };
  const ids = { an: '', writing: '', speaking: '', archived: '' };
  const posts = { old: '', popular: '', recent: '', capped: '', speaking: '', private: '', deleted: '', archived: '', edited: '' };
  let mailbox = new MemoryMailer();

  const send = (method: 'post' | 'put' | 'patch' | 'delete', path: string, body: object, cookie: string) =>
    request(app)[method](`/api/v1${path}`).set('Cookie', cookie).set('Origin', origin).send(body);
  const get = (path: string, cookie?: string) => {
    const call = request(app).get(`/api/v1${path}`);
    return cookie ? call.set('Cookie', cookie) : call;
  };
  const errorCode = (response: request.Response) => response.body.error?.code;

  const writingScores = { taskResponse: 7, coherenceCohesion: 6, lexicalResource: 7, grammaticalRange: 6 };
  const speakingScores = { fluencyCoherence: 7, lexicalResource: 7, grammaticalRange: 7, pronunciation: 6 };
  const grade = (submissionId: string, cookie: string, body: object = {}) =>
    send('post', `/forum/submissions/${submissionId}/grading`, { submissionEditedAt: null, scores: writingScores, feedback: 'Bố cục rõ.', ...body }, cookie);

  async function waitForMail(count: number) {
    for (let tries = 0; tries < 100 && mailbox.sent.length < count; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(mailbox.sent.length, count);
  }

  async function post(sectionId: string, hoursAgo: number, options: { visibility?: 'PUBLIC' | 'PRIVATE'; deleted?: boolean; edited?: boolean; speaking?: boolean } = {}) {
    const section = await prisma.forumSection.findUniqueOrThrow({ where: { id: sectionId }, include: { questions: true } });
    const submission = await prisma.submission.create({
      data: {
        sectionId,
        authorId: ids.an,
        durationSeconds: 600,
        visibility: options.visibility ?? 'PUBLIC',
        createdAt: new Date(Date.now() - hoursAgo * hour),
        deletedAt: options.deleted ? new Date() : null,
        editedAt: options.edited ? new Date() : null,
        answers: {
          create: section.questions.map((question) => options.speaking
            ? { questionId: question.id, audioKey: `speaking/${ids.an}/${question.id}.webm`, durationSeconds: 30 }
            : { questionId: question.id, textContent: 'Some people think that...', wordCount: 4 }),
        },
      },
    });
    return submission.id;
  }

  async function vote(submissionId: string, count: number) {
    const voters = await prisma.user.findMany({ where: { email: { in: voterEmails } }, take: count });
    await prisma.vote.createMany({ data: voters.map((voter) => ({ userId: voter.id, submissionId })) });
  }

  async function approvedTeacher(email: string, displayName: string) {
    const user = await prisma.user.create({ data: { email, passwordHash: 'x', role: 'TEACHER', displayName, teacherVerifiedAt: new Date() } });
    await prisma.teacherApplication.create({
      data: { userId: user.id, status: 'APPROVED', certificateName: displayName, introduction: 'IELTS 8.5', decidedAt: new Date(), evidence: [{ key: 'k', name: 'n', kind: 'OTHER', contentType: 'application/pdf', size: 1 }] },
    });
    return `bandup_access=${await createAccessToken(user.id)}`;
  }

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
    await cleanUp();
    const an = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x', displayName: 'An' } });
    const binh = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x', displayName: 'Binh' } });
    const hoa = await prisma.user.create({ data: { email: emails[4], passwordHash: 'x', role: 'TEACHER', displayName: 'Hoa' } });
    await prisma.teacherApplication.create({
      data: { userId: hoa.id, certificateName: 'Hoa', introduction: 'CELTA', evidence: [{ key: 'k', name: 'n', kind: 'OTHER', contentType: 'application/pdf', size: 1 }] },
    });
    const admin = await prisma.user.create({ data: { email: emails[5], passwordHash: 'x', role: 'ADMIN' } });
    await prisma.user.createMany({ data: voterEmails.map((email) => ({ email, passwordHash: 'x' })) });

    ids.an = an.id;
    cookies.an = `bandup_access=${await createAccessToken(an.id)}`;
    cookies.binh = `bandup_access=${await createAccessToken(binh.id)}`;
    cookies.hoa = `bandup_access=${await createAccessToken(hoa.id)}`;
    cookies.admin = `bandup_access=${await createAccessToken(admin.id)}`;
    cookies.lan = await approvedTeacher(emails[2], 'Cô Lan');
    cookies.minh = await approvedTeacher(emails[3], 'Thầy Minh');

    const section = (skill: 'WRITING' | 'SPEAKING', status: 'ACTIVE' | 'INACTIVE', questionCount: number) => prisma.forumSection.create({
      data: {
        skill, part: skill === 'WRITING' ? 2 : 1, category: skill === 'WRITING' ? 'DISCUSSION' : null, title: `${skill} ${status}`, status, publishedAt: new Date(),
        questions: { create: Array.from({ length: questionCount }, (_, index) => ({ questionOrder: index + 1, content: `Question ${index + 1}` })) },
      },
    });
    ids.writing = (await section('WRITING', 'ACTIVE', 1)).id;
    ids.speaking = (await section('SPEAKING', 'ACTIVE', 2)).id;
    ids.archived = (await section('WRITING', 'INACTIVE', 1)).id;

    posts.old = await post(ids.writing, 48);
    posts.popular = await post(ids.writing, 6);
    posts.recent = await post(ids.writing, 2);
    posts.capped = await post(ids.writing, 1);
    posts.speaking = await post(ids.speaking, 0.5, { speaking: true });
    posts.private = await post(ids.writing, 100, { visibility: 'PRIVATE' });
    posts.deleted = await post(ids.writing, 100, { deleted: true });
    posts.archived = await post(ids.archived, 100);
    posts.edited = await post(ids.writing, 0.2, { edited: true });
    await vote(posts.popular, 5);
    await vote(posts.recent, 1);
    await vote(posts.capped, 10);
  });

  beforeEach(() => {
    mailbox = new MemoryMailer();
    useMailerForTests(mailbox);
  });

  after(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  test('overall band follows the IELTS rounding', () => {
    assert.equal(overallBandOf([7, 6, 7, 6]), 6.5);
    assert.equal(overallBandOf([7, 7, 7, 6]), 7);
    assert.equal(overallBandOf([6, 6, 6, 5]), 6);
    assert.equal(overallBandOf([5, 5, 5, 6]), 5.5);
    assert.equal(overallBandOf([9, 9, 9, 9]), 9);
  });

  describe('Grading', () => {
    test('only verified teachers reach the teacher APIs', async () => {
      assert.equal(errorCode(await get('/teacher/grading-queue', cookies.hoa)), 'TEACHER_NOT_APPROVED');
      assert.equal(errorCode(await grade(posts.old, cookies.hoa)), 'TEACHER_NOT_APPROVED');
      assert.equal(errorCode(await get('/teacher/grading-queue', cookies.an)), 'FORBIDDEN');
      assert.equal(errorCode(await get('/teacher/gradings', cookies.admin)), 'FORBIDDEN');
      assert.equal((await get('/teacher/grading-queue')).status, 401);
    });

    test('the queue ranks by waiting time plus capped upvotes, or by age', async () => {
      const queue = await get('/teacher/grading-queue?skill=WRITING', cookies.lan);
      assert.equal(queue.status, 200);
      assert.deepEqual(queue.body.items.map((item: { submissionId: string }) => item.submissionId), [posts.popular, posts.capped, posts.old, posts.recent, posts.edited]);
      assert.equal(queue.body.total, 5);
      const popular = queue.body.items[0];
      assert.deepEqual([popular.upvotes, popular.waitingHours, popular.priority, popular.wordCount], [5, 6, 66, 4]);
      assert.equal(queue.body.items[1].priority, 1 + 60);

      const oldest = await get('/teacher/grading-queue?skill=WRITING&sort=oldest', cookies.lan);
      assert.deepEqual(oldest.body.items.map((item: { submissionId: string }) => item.submissionId), [posts.old, posts.popular, posts.recent, posts.capped, posts.edited]);

      const speaking = await get('/teacher/grading-queue?skill=SPEAKING', cookies.lan);
      assert.deepEqual(speaking.body.items.map((item: { submissionId: string; recordingSeconds: number }) => [item.submissionId, item.recordingSeconds]), [[posts.speaking, 60]]);
    });

    test('a grading must use the criteria of the skill and whole bands', async () => {
      assert.equal((await grade(posts.old, cookies.lan, { scores: speakingScores })).status, 400);
      assert.equal((await grade(posts.old, cookies.lan, { scores: { ...writingScores, taskResponse: 10 } })).status, 400);
      assert.equal((await grade(posts.old, cookies.lan, { scores: { ...writingScores, taskResponse: 6.5 } })).status, 400);
      assert.equal((await grade(posts.old, cookies.lan, { feedback: ' ' })).status, 400);
    });

    test('private, deleted and archived submissions cannot be graded', async () => {
      assert.equal((await grade(posts.private, cookies.lan)).status, 404);
      assert.equal(errorCode(await grade(posts.deleted, cookies.lan)), 'CONTENT_DELETED');
      assert.equal(errorCode(await grade(posts.archived, cookies.lan)), 'SECTION_ARCHIVED');
    });

    test('a grading on an older version of the submission is refused', async () => {
      assert.equal(errorCode(await grade(posts.edited, cookies.lan)), 'SUBMISSION_CHANGED');
      assert.equal(errorCode(await grade(posts.old, cookies.lan, { submissionEditedAt: new Date().toISOString() })), 'SUBMISSION_CHANGED');

      const opened = await get(`/forum/submissions/${posts.edited}`, cookies.lan);
      assert.equal((await grade(posts.edited, cookies.lan, { submissionEditedAt: opened.body.editedAt })).status, 201);
    });

    test('a teacher grades once, the author is emailed, and the submission leaves the queue', async () => {
      const graded = await grade(posts.old, cookies.lan);
      assert.equal(graded.status, 201);
      assert.equal(graded.body.overallBand, 6.5);
      assert.deepEqual(graded.body.scores, writingScores);
      assert.deepEqual([graded.body.teacher.displayName, graded.body.teacher.verified], ['Cô Lan', true]);
      assert.equal(errorCode(await grade(posts.old, cookies.minh)), 'ALREADY_GRADED');

      await waitForMail(1);
      assert.equal(mailbox.sent[0].to, emails[0]);
      assert.match(mailbox.sent[0].text, /overall 6\.5/);
      assert.ok(mailbox.sent[0].text.includes(`https://app.bandup.test/forum/post/${posts.old}`));

      const queue = await get('/teacher/grading-queue?skill=WRITING', cookies.minh);
      assert.ok(!queue.body.items.some((item: { submissionId: string }) => item.submissionId === posts.old));

      const speaking = await send('post', `/forum/submissions/${posts.speaking}/grading`, { submissionEditedAt: null, scores: speakingScores, feedback: 'Phát âm rõ.' }, cookies.lan);
      assert.equal(speaking.status, 201);
      assert.equal(speaking.body.overallBand, 7);
    });

    test('a graded submission is locked, but comments and votes stay open', async () => {
      const asAuthor = await get(`/forum/submissions/${posts.old}`, cookies.an);
      assert.equal(asAuthor.body.grading.overallBand, 6.5);
      assert.deepEqual(asAuthor.body.permissions, {
        canEdit: false, canChangeVisibility: false, canDelete: false, canComment: true, canVote: false, canGrade: false, canEditGrading: false,
      });
      const asGrader = await get(`/forum/submissions/${posts.old}`, cookies.lan);
      assert.deepEqual([asGrader.body.permissions.canGrade, asGrader.body.permissions.canEditGrading], [false, true]);
      const ungraded = await get(`/forum/submissions/${posts.recent}`, cookies.minh);
      assert.equal(ungraded.body.permissions.canGrade, true);
      assert.equal((await get(`/forum/submissions/${posts.recent}`, cookies.hoa)).body.permissions.canGrade, false);

      const questionId = asAuthor.body.answers[0].question.id;
      assert.equal(errorCode(await send('patch', `/forum/submissions/${posts.old}`, { answers: [{ questionId, content: 'New text' }] }, cookies.an)), 'SUBMISSION_LOCKED');
      assert.equal(errorCode(await send('put', `/forum/submissions/${posts.old}/visibility`, { visibility: 'PRIVATE' }, cookies.an)), 'SUBMISSION_LOCKED');
      assert.equal(errorCode(await send('delete', `/forum/submissions/${posts.old}`, {}, cookies.an)), 'SUBMISSION_LOCKED');

      assert.equal((await send('post', `/forum/submissions/${posts.old}/comments`, { content: 'Cảm ơn cô!' }, cookies.an)).status, 201);
      assert.equal((await send('put', `/forum/submissions/${posts.old}/vote`, {}, cookies.binh)).status, 200);
    });

    test('lists show the grading summary and filter by graded', async () => {
      const mine = await get('/forum/me/submissions', cookies.an);
      const old = mine.body.items.find((item: { id: string }) => item.id === posts.old);
      assert.equal(old.grading.overallBand, 6.5);
      assert.equal(mine.body.items.find((item: { id: string }) => item.id === posts.recent).grading, null);

      const graded = await get(`/forum/submissions?sectionId=${ids.writing}&graded=true`);
      assert.deepEqual(new Set(graded.body.items.map((item: { id: string }) => item.id)), new Set([posts.old, posts.edited]));
      const waiting = await get(`/forum/submissions?sectionId=${ids.writing}&graded=false`);
      assert.ok(!waiting.body.items.some((item: { id: string }) => item.id === posts.old));
    });

    test('only the grader changes a grading, and the author is emailed again', async () => {
      const path = `/forum/submissions/${posts.old}/grading`;
      const body = { scores: { ...writingScores, lexicalResource: 8 }, feedback: 'Từ vựng tốt hơn mình nghĩ.' };
      assert.equal(errorCode(await send('put', path, body, cookies.minh)), 'FORBIDDEN');
      assert.equal((await send('put', `/forum/submissions/${posts.recent}/grading`, body, cookies.lan)).status, 404);

      const edited = await send('put', path, body, cookies.lan);
      assert.equal(edited.status, 200);
      assert.equal(edited.body.overallBand, 7);
      assert.ok(edited.body.editedAt);

      await waitForMail(1);
      assert.match(mailbox.sent[0].subject, /cập nhật/);
    });

    test('a teacher sees what they graded this week', async () => {
      const mine = await get('/teacher/gradings', cookies.lan);
      assert.equal(mine.status, 200);
      assert.equal(mine.body.total, 3);
      assert.equal(mine.body.gradedThisWeek, 3);
      assert.deepEqual(mine.body.items[0].submissionId, posts.speaking);

      const none = await get('/teacher/gradings', cookies.minh);
      assert.deepEqual([none.body.total, none.body.gradedThisWeek], [0, 0]);
    });
  });
}
