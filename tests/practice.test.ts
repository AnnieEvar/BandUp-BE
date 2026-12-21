/*
 * Integration test cho module practice (học viên), chạy trên PostgreSQL THẬT.
 * Chạy: đặt TEST_DATABASE_URL trỏ tới database test (ví dụ bandup_test) rồi `npm test`.
 * Bảng question bank và practice của database test bị xóa sạch mỗi lần chạy.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('practice integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
} else {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'access-token-test-secret-longer-than-32-characters';
  process.env.TRUSTED_ORIGINS = 'http://localhost:3000';

  const [{ app }, { prisma }, { createAccessToken }, { changeTestStatus }, { changeSectionStatus }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma.js'),
    import('../src/modules/auth/domain/token.service.js'),
    import('../src/modules/question-bank/domain/practice-test.service.js'),
    import('../src/modules/question-bank/domain/practice-section.service.js'),
  ]);

  const base = '/api/v1/practice';
  const origin = 'http://localhost:3000';
  const emails = ['pr-student@example.test', 'pr-other@example.test', 'pr-admin@example.test'];

  const as = (cookie: string) => ({
    get: (path: string) => request(app).get(base + path).set('Cookie', cookie),
    post: (path: string, body?: object) => request(app).post(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    put: (path: string, body: object) => request(app).put(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
  });
  let api = as('');
  let other = as('');

  const ids = { test: '', draftTest: '', s1: '', s2: '', s3: '', standalone: '', draftSection: '' };
  const anchor = { startXPath: './div[1]/p[1]/text()[1]', startOffset: 0, endXPath: './div[1]/p[1]/text()[1]', endOffset: 10 };

  const tfngQuestions = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      questionOrder: index + 1,
      content: `Statement ${index + 1}`,
      questionData: {},
      answerData: { value: 'TRUE' },
      explanation: 'Paragraph A says so.',
    }));

  // Reading test: Part 1 = 13 TFNG, Part 2 = 1 "Choose TWO" + 11 gap filling, Part 3 = 14 matching headings → 40.
  async function seedContent() {
    const test = await prisma.practiceTest.create({ data: { skill: 'READING', title: 'Cambridge Test 1', topic: 'Sport', status: 'ACTIVE' } });
    ids.test = test.id;

    const section = (title: string, sectionOrder: number, groups: object[]) =>
      prisma.practiceSection.create({
        data: {
          practiceTestId: test.id, sectionOrder, skill: 'READING', title, contentText: 'A passage.', status: 'ACTIVE',
          groups: { create: groups as never },
        },
      });

    ids.s1 = (await section('The World Cup ball', 1, [
      { groupOrder: 1, questionType: 'TRUE_FALSE_NOT_GIVEN', instruction: 'TRUE, FALSE or NOT GIVEN?', questions: { create: tfngQuestions(13) } },
    ])).id;

    ids.s2 = (await section('Rivers', 2, [
      {
        groupOrder: 1, questionType: 'MULTIPLE_CHOICE_MULTIPLE', instruction: 'Choose TWO letters.',
        questions: { create: [{
          questionOrder: 1, content: 'Which TWO benefits?',
          questionData: { options: [{ key: 'A', text: 'Cost' }, { key: 'B', text: 'Speed' }, { key: 'C', text: 'Safety' }], selectCount: 2 },
          answerData: { keys: ['A', 'C'] },
        }] },
      },
      {
        groupOrder: 2, questionType: 'GAP_FILLING', instruction: 'ONE OR TWO WORDS.',
        questions: { create: Array.from({ length: 11 }, (_, index) => ({
          questionOrder: index + 1, content: `Gap ${index + 1}`, questionData: {},
          answerData: { accepted: index === 0 ? ['river bank', 'riverbank'] : ['word'] },
        })) },
      },
    ])).id;

    ids.s3 = (await section('Headings', 3, [
      {
        groupOrder: 1, questionType: 'MATCHING_HEADINGS', instruction: 'Choose the correct heading.',
        sharedOptions: { options: [{ key: 'i', text: 'Origins' }, { key: 'ii', text: 'Future' }], allowReuse: true },
        questions: { create: Array.from({ length: 14 }, (_, index) => ({
          questionOrder: index + 1, content: `Paragraph ${index + 1}`, questionData: {}, answerData: { key: 'i' },
        })) },
      },
    ])).id;

    ids.standalone = (await prisma.practiceSection.create({
      data: {
        skill: 'READING', title: 'Standalone passage', contentText: 'Another passage.', status: 'ACTIVE',
        groups: { create: [
          { groupOrder: 1, questionType: 'YES_NO_NOT_GIVEN', instruction: 'YES, NO or NOT GIVEN?',
            questions: { create: [{ questionOrder: 1, content: 'Claim', questionData: {}, answerData: { value: 'NO' } }] } },
          { groupOrder: 2, questionType: 'OTHER', instruction: 'Write two letters.',
            questions: { create: [{ questionOrder: 1, content: 'Which two?', questionData: {}, answerData: { mode: 'MULTI_KEY', keys: ['A', 'B'] } }] } },
        ] },
      },
    })).id;

    ids.draftSection = (await prisma.practiceSection.create({
      data: { skill: 'READING', title: 'Draft passage', contentText: 'Draft.' },
    })).id;
    ids.draftTest = (await prisma.practiceTest.create({ data: { skill: 'READING', title: 'Draft test' } })).id;
  }

  async function questionIdsOf(sectionId: string) {
    const groups = await prisma.questionGroup.findMany({
      where: { sectionId },
      orderBy: { groupOrder: 'asc' },
      select: { questions: { orderBy: { questionOrder: 'asc' }, select: { id: true } } },
    });
    return groups.map((group) => group.questions.map((question) => question.id));
  }

  before(async () => {
    await prisma.practiceAttempt.deleteMany();
    await prisma.question.deleteMany();
    await prisma.questionGroup.deleteMany();
    await prisma.practiceSection.deleteMany();
    await prisma.practiceTest.deleteMany();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });

    const student = await prisma.user.create({ data: { email: emails[0], passwordHash: 'x' } });
    const otherStudent = await prisma.user.create({ data: { email: emails[1], passwordHash: 'x' } });
    api = as(`bandup_access=${await createAccessToken(student.id)}`);
    other = as(`bandup_access=${await createAccessToken(otherStudent.id)}`);

    await seedContent();
  });

  after(() => prisma.$disconnect());

  describe('Xem đề (PR-01 → PR-04)', () => {
    test('chỉ thấy bộ đề ACTIVE; chi tiết có các part và khung giờ', async () => {
      const list = await api.get('/tests?skill=READING');
      assert.equal(list.status, 200);
      assert.deepEqual(list.body.items.map((test: any) => test.id), [ids.test]);
      assert.equal(list.body.items[0].totalQuestions, 40);

      const detail = await api.get(`/tests/${ids.test}`);
      assert.deepEqual(detail.body.sections.map((section: any) => section.part), [1, 2, 3]);
      assert.deepEqual(detail.body.sections.map((section: any) => section.totalQuestions), [13, 13, 14]);
      assert.deepEqual(detail.body.timeLimit, { min: 50, max: 70, step: 5, default: 60 });

      assert.equal((await api.get(`/tests/${ids.draftTest}`)).status, 404);
    });

    test('lọc section theo part và dạng câu; section lẻ có part = null; DRAFT bị ẩn', async () => {
      const part2 = await api.get('/sections?part=2');
      assert.deepEqual(part2.body.items.map((section: any) => section.id), [ids.s2]);
      assert.deepEqual(part2.body.items[0].practiceTest, { id: ids.test, title: 'Cambridge Test 1' });

      const headings = await api.get('/sections?questionType=MATCHING_HEADINGS');
      assert.deepEqual(headings.body.items.map((section: any) => section.id), [ids.s3]);

      const all = await api.get('/sections');
      assert.equal(all.body.total, 4);
      const standalone = all.body.items.find((section: any) => section.id === ids.standalone);
      assert.equal(standalone.part, null);
      assert.equal(standalone.practiceTest, null);

      assert.equal((await api.get(`/sections/${ids.draftSection}`)).status, 404);
      assert.equal((await api.get('/sections?part=5')).status, 400);
    });

    test('khách chưa đăng nhập xem được danh mục nhưng không làm bài được', async () => {
      const guest = request(app);
      const tests = await guest.get(`${base}/tests`);
      assert.equal(tests.status, 200);
      assert.equal(tests.body.items.length, 1);
      assert.equal((await guest.get(`${base}/tests/${ids.test}`)).status, 200);
      assert.equal((await guest.get(`${base}/sections`)).status, 200);
      assert.equal((await guest.get(`${base}/sections/${ids.s1}`)).status, 200);

      assert.equal((await guest.get(`${base}/attempts`)).status, 401);
      const start = await guest.post(`${base}/attempts`).set('Origin', origin).send({ practiceTestId: ids.test });
      assert.equal(start.status, 401);
    });
  });

  describe('Luồng full test: bắt đầu → làm lại → nộp → xem lại → lịch sử', () => {
    let attemptId = '';

    test('bắt đầu: đồng hồ mặc định 60 phút, đánh số câu IELTS, không lộ đáp án', async () => {
      const response = await api.post('/attempts', { practiceTestId: ids.test });
      assert.equal(response.status, 201);
      assert.equal(response.body.status, 'IN_PROGRESS');
      assert.equal(response.body.mode, 'TEST');
      assert.equal(response.body.timeLimitMinutes, 60);
      assert.equal(new Date(response.body.deadlineAt).getTime() - new Date(response.body.startedAt).getTime(), 60 * 60_000);

      const [, part2] = response.body.content.sections;
      assert.equal(part2.groups[0].questions[0].number, 14);
      assert.equal(part2.groups[0].questions[0].units, 2);
      assert.equal(part2.groups[1].questions[0].number, 16);
      assert.equal(response.body.content.sections[2].groups[0].questions.at(-1).number, 40);

      const text = JSON.stringify(response.body);
      assert.ok(!text.includes('answerData') && !text.includes('explanation'));
      attemptId = response.body.id;
    });

    test('400 khi giờ sai khoảng hoặc gửi giờ cho section lẻ; 404 khi đề chưa công bố', async () => {
      const bad = await api.post('/attempts', { practiceTestId: ids.test, timeLimitMinutes: 45 });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.error.details[0].path, 'timeLimitMinutes');
      assert.equal((await api.post('/attempts', { sectionId: ids.s1, timeLimitMinutes: 20 })).status, 400);
      assert.equal((await api.post('/attempts', { practiceTestId: ids.draftTest })).status, 404);
    });

    test('bắt đầu lại cùng đề thì lượt dở cũ bị xóa', async () => {
      const again = await api.post('/attempts', { practiceTestId: ids.test, timeLimitMinutes: 70 });
      assert.equal(again.status, 201);
      assert.equal((await api.get(`/attempts/${attemptId}`)).status, 404);
      attemptId = again.body.id;

      const reload = await api.get(`/attempts/${attemptId}`);
      assert.equal(reload.body.status, 'IN_PROGRESS');
      assert.equal(reload.body.timeLimitMinutes, 70);
    });

    test('400 khi câu trả lời sai hình dạng hoặc câu không thuộc đề, không lưu gì', async () => {
      const [[firstTfng]] = await questionIdsOf(ids.s1);
      const [[foreign]] = await questionIdsOf(ids.standalone);
      const response = await api.post(`/attempts/${attemptId}/submit`, {
        answers: [
          { questionId: firstTfng, answer: { key: 'A' } },
          { questionId: foreign, answer: { value: 'NO' } },
        ],
        annotations: [{ sectionId: ids.standalone, type: 'HIGHLIGHT', selectedText: 'x', anchor }],
      });
      assert.equal(response.status, 400);
      const paths: string[] = response.body.error.details.map((detail: any) => detail.path);
      assert.ok(paths.some((path) => path.startsWith('answers.0.answer')));
      assert.ok(paths.includes('answers.1.questionId'));
      assert.ok(paths.includes('annotations.0.sectionId'));
      assert.equal(await prisma.practiceAnswer.count(), 0);
    });

    test('nộp bài: BE tự chấm, tính band Academic, lưu highlight và note', async () => {
      const [[...tfng]] = await questionIdsOf(ids.s1);
      const [[mcm], gaps] = await questionIdsOf(ids.s2);
      const [headings] = await questionIdsOf(ids.s3);

      const answers = [
        ...tfng.map((questionId, index) => ({ questionId, answer: { value: index === 0 ? 'FALSE' : 'TRUE' } })),
        { questionId: mcm, answer: { keys: ['A', 'B'] } },
        { questionId: gaps[0], answer: { text: '  River   BANK ' } },
        ...headings.map((questionId) => ({ questionId, answer: { key: 'i' } })),
      ];
      const response = await api.post(`/attempts/${attemptId}/submit`, {
        answers,
        annotations: [
          { sectionId: ids.s1, type: 'HIGHLIGHT', selectedText: 'goalkeeper', anchor },
          { sectionId: ids.s2, type: 'NOTE', selectedText: 'river', content: 'check paragraph B', anchor },
        ],
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.status, 'SUBMITTED');
      assert.equal(response.body.score, 28);
      assert.equal(response.body.maxScore, 40);
      assert.equal(response.body.band, 6.5);
      assert.equal(response.body.annotations.length, 2);

      const firstQuestion = response.body.content.sections[0].groups[0].questions[0];
      assert.deepEqual(firstQuestion.answerData, { value: 'TRUE' });
      assert.deepEqual(firstQuestion.yourAnswer, { value: 'FALSE' });
      assert.equal(firstQuestion.score, 0);
      assert.equal(firstQuestion.explanation, 'Paragraph A says so.');

      const choose = response.body.content.sections[1].groups[0].questions[0];
      assert.equal(choose.score, 1);
      const blankGap = response.body.content.sections[1].groups[1].questions[1];
      assert.equal(blankGap.yourAnswer, null);
    });

    test('409 khi nộp lại; người khác xem lượt làm thì 404', async () => {
      const again = await api.post(`/attempts/${attemptId}/submit`, { answers: [], annotations: [] });
      assert.equal(again.status, 409);
      assert.equal(again.body.error.code, 'ATTEMPT_SUBMITTED');
      assert.equal((await other.get(`/attempts/${attemptId}`)).status, 404);
    });

    test('sau khi nộp vẫn sửa được highlight và note (ghi đè cả danh sách)', async () => {
      const invalid = await api.put(`/attempts/${attemptId}/annotations`, {
        annotations: [{ sectionId: ids.s1, type: 'NOTE', selectedText: 'x', anchor }],
      });
      assert.equal(invalid.status, 400);
      assert.equal(invalid.body.error.details[0].path, 'annotations.0.content');

      const saved = await api.put(`/attempts/${attemptId}/annotations`, {
        annotations: [{ sectionId: ids.s3, type: 'NOTE', selectedText: 'Origins', content: 'heading i', anchor }],
      });
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body.annotations.map((annotation: any) => annotation.content), ['heading i']);

      const review = await api.get(`/attempts/${attemptId}`);
      assert.equal(review.body.annotations.length, 1);
    });

    test('lịch sử chỉ có lượt đã nộp của chính mình, lọc được theo chế độ', async () => {
      const history = await api.get('/attempts');
      assert.equal(history.body.total, 1);
      assert.equal(history.body.items[0].mode, 'TEST');
      assert.equal(history.body.items[0].target.title, 'Cambridge Test 1');
      assert.equal((await api.get('/attempts?mode=SECTION')).body.total, 0);
      assert.equal((await other.get('/attempts')).body.total, 0);
    });
  });

  describe('Luồng section lẻ', () => {
    let attemptId = '';

    test('bắt đầu: không giới hạn giờ, số câu bắt đầu từ 1', async () => {
      const response = await api.post('/attempts', { sectionId: ids.standalone });
      assert.equal(response.status, 201);
      assert.equal(response.body.mode, 'SECTION');
      assert.equal(response.body.timeLimitMinutes, null);
      assert.equal(response.body.deadlineAt, null);
      assert.equal(response.body.content.sections[0].part, null);
      assert.equal(response.body.content.sections[0].groups[0].questions[0].number, 1);
      attemptId = response.body.id;
    });

    test('chưa nộp thì không sửa annotation qua PUT', async () => {
      const response = await api.put(`/attempts/${attemptId}/annotations`, { annotations: [] });
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'ATTEMPT_IN_PROGRESS');
    });

    test('đề chuyển INACTIVE khi đang làm vẫn nộp được; không có band', async () => {
      await prisma.practiceSection.update({ where: { id: ids.standalone }, data: { status: 'INACTIVE' } });
      const [[claim], [twoLetters]] = await questionIdsOf(ids.standalone);

      const tooMany = await api.post(`/attempts/${attemptId}/submit`, {
        answers: [{ questionId: twoLetters, answer: { keys: ['A', 'B', 'C'] } }],
        annotations: [],
      });
      assert.equal(tooMany.status, 400);

      const response = await api.post(`/attempts/${attemptId}/submit`, {
        answers: [
          { questionId: claim, answer: { value: 'NO' } },
          { questionId: twoLetters, answer: { keys: ['B', 'D'] } },
        ],
        annotations: [],
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.score, 2);
      assert.equal(response.body.maxScore, 3);
      assert.equal(response.body.band, null);

      assert.equal((await api.post('/attempts', { sectionId: ids.standalone })).status, 404);
      assert.equal((await api.get('/attempts?mode=SECTION')).body.items[0].target.part, null);
    });
  });

  describe('chấm lại khi công bố lại', () => {
    const scoreOf = (where: object) =>
      prisma.practiceAttempt.findFirstOrThrow({ where: { status: 'SUBMITTED', ...where }, select: { id: true, score: true, maxScore: true, band: true } });

    test('công bố lại bộ đề: điểm giảm theo đáp án mới, chấm cả lượt luyện riêng part; đề khác không đổi', async () => {
      const [headings] = await questionIdsOf(ids.s3);
      const started = await api.post('/attempts', { sectionId: ids.s3 });
      await api.post(`/attempts/${started.body.id}/submit`, {
        answers: headings.map((questionId) => ({ questionId, answer: { key: 'i' } })),
        annotations: [],
      });
      assert.equal((await scoreOf({ sectionId: ids.s3 })).score, 14);

      await changeTestStatus(ids.test, 'INACTIVE');
      await prisma.question.updateMany({ where: { id: { in: headings.slice(0, 5) } }, data: { answerData: { key: 'ii' } } });
      await changeTestStatus(ids.test, 'ACTIVE');

      const full = await scoreOf({ practiceTestId: ids.test });
      assert.equal(full.score, 23);
      assert.equal(full.maxScore, 40);
      assert.equal(Number(full.band), 6);

      const part = await scoreOf({ sectionId: ids.s3 });
      assert.equal(part.score, 9);
      assert.equal(part.maxScore, 14);
      assert.equal(part.band, null);

      const review = await api.get(`/attempts/${full.id}`);
      assert.equal(review.body.score, 23);
      assert.equal(review.body.content.sections[2].groups[0].questions[0].score, 0);

      assert.equal((await scoreOf({ sectionId: ids.standalone })).score, 2);
    });

    test('công bố lại section lẻ: điểm tăng theo đáp án mới', async () => {
      const [, [twoLetters]] = await questionIdsOf(ids.standalone);
      await prisma.question.update({ where: { id: twoLetters }, data: { answerData: { mode: 'MULTI_KEY', keys: ['B', 'D'] } } });
      await changeSectionStatus(ids.standalone, 'ACTIVE');

      const attempt = await scoreOf({ sectionId: ids.standalone });
      assert.equal(attempt.score, 3);
      assert.equal(attempt.maxScore, 3);
    });
  });

  describe('chỉ STUDENT làm bài; danh mục kèm lượt nộp gần nhất', () => {
    test('ADMIN bị chặn ở API làm bài nhưng vẫn xem được danh mục', async () => {
      const admin = await prisma.user.create({ data: { email: emails[2], passwordHash: 'x', role: 'ADMIN' } });
      const asAdmin = as(`bandup_access=${await createAccessToken(admin.id)}`);

      const start = await asAdmin.post('/attempts', { practiceTestId: ids.test });
      assert.equal(start.status, 403);
      assert.equal(start.body.error.code, 'FORBIDDEN');
      assert.equal((await asAdmin.get('/attempts')).status, 403);
      assert.equal((await asAdmin.get('/tests')).status, 200);
    });

    test('bộ đề hiện band của lượt full test đã nộp gần nhất', async () => {
      const full = await prisma.practiceAttempt.findFirstOrThrow({ where: { practiceTestId: ids.test, status: 'SUBMITTED' } });
      const expected = { id: full.id, band: 6, submittedAt: full.submittedAt!.toISOString() };

      assert.deepEqual((await api.get('/tests')).body.items[0].myLastAttempt, expected);
      assert.deepEqual((await api.get(`/tests/${ids.test}`)).body.myLastAttempt, expected);
    });

    test('section chỉ tính lượt luyện riêng, bỏ qua lượt dở, lấy lượt nộp mới nhất', async () => {
      const sections = async () => {
        const items = (await api.get('/sections')).body.items;
        return Object.fromEntries(items.map((section: any) => [section.id, section.myLastAttempt]));
      };

      let byId = await sections();
      assert.equal(byId[ids.s1], null);
      assert.equal(byId[ids.s3].score, 9);
      assert.equal(byId[ids.s3].maxScore, 14);
      assert.equal(byId[ids.s3].band, undefined);

      const [headings] = await questionIdsOf(ids.s3);
      const retry = await api.post('/attempts', { sectionId: ids.s3 });
      assert.equal((await sections())[ids.s3].score, 9);

      await api.post(`/attempts/${retry.body.id}/submit`, {
        answers: headings.map((questionId) => ({ questionId, answer: { key: 'ii' } })),
        annotations: [],
      });
      byId = await sections();
      assert.equal(byId[ids.s3].id, retry.body.id);
      assert.equal(byId[ids.s3].score, 5);
      assert.deepEqual((await api.get(`/sections/${ids.s3}`)).body.myLastAttempt, byId[ids.s3]);
    });

    test('khách, cookie hỏng và học viên khác đều nhận myLastAttempt = null', async () => {
      const guest = await request(app).get(`${base}/tests`);
      assert.equal(guest.body.items[0].myLastAttempt, null);

      const broken = await as('bandup_access=not-a-token').get(`/sections/${ids.s3}`);
      assert.equal(broken.status, 200);
      assert.equal(broken.body.myLastAttempt, null);

      assert.equal((await other.get(`/tests/${ids.test}`)).body.myLastAttempt, null);
    });
  });

  describe('Source, lọc nhiều giá trị, lượt dở và lịch sử', () => {
    let listeningTest = '';
    let listeningSection = '';
    let testAttempt = '';
    let sectionAttempt = '';

    before(async () => {
      await prisma.practiceTest.update({ where: { id: ids.test }, data: { source: 'Cambridge 18' } });
      const test = await prisma.practiceTest.create({
        data: { skill: 'LISTENING', title: 'Cambridge 19 Listening 1', source: 'Cambridge 19', status: 'ACTIVE' },
      });
      listeningTest = test.id;
      listeningSection = (await prisma.practiceSection.create({
        data: {
          practiceTestId: test.id, sectionOrder: 1, skill: 'LISTENING', title: 'Hotel booking', status: 'ACTIVE',
          audioUrl: 'https://storage.test/audio/33333333-3333-4333-8333-333333333333.mp3', transcript: 'The hotel is called Kingston.',
          groups: { create: [{
            groupOrder: 1, questionType: 'GAP_FILLING', instruction: 'ONE WORD.', content: { text: 'Hotel: {{1}}' },
            questions: { create: [{ questionOrder: 1, content: 'Hotel name', questionData: {}, answerData: { accepted: ['Kingston'] } }] },
          }] },
        },
      })).id;
    });

    test('PR-10 trả các source của đề ACTIVE, lọc được theo skill', async () => {
      assert.deepEqual((await api.get('/sources')).body.items, ['Cambridge 18', 'Cambridge 19']);
      assert.deepEqual((await api.get('/sources?skill=LISTENING')).body.items, ['Cambridge 19']);
    });

    test('lọc bộ đề theo nhiều source (OR), kết quả có source', async () => {
      const both = await api.get('/tests?source=Cambridge%2018&source=Cambridge%2019');
      assert.equal(both.body.total, 2);

      const one = await api.get('/tests?source=Cambridge%2019');
      assert.deepEqual(one.body.items.map((test: any) => test.id), [listeningTest]);
      assert.equal(one.body.items[0].source, 'Cambridge 19');
      assert.equal((await api.get(`/tests/${listeningTest}`)).body.source, 'Cambridge 19');
    });

    test('lọc section theo nhiều dạng câu (OR) và kết hợp với source (AND); total tính sau khi lọc', async () => {
      const types = await api.get('/sections?questionType=MATCHING_HEADINGS&questionType=GAP_FILLING');
      assert.deepEqual(new Set(types.body.items.map((section: any) => section.id)), new Set([ids.s2, ids.s3, listeningSection]));
      assert.equal(types.body.total, 3);

      const gapsFromCambridge18 = await api.get('/sections?questionType=GAP_FILLING&source=Cambridge%2018');
      assert.deepEqual(gapsFromCambridge18.body.items.map((section: any) => section.id), [ids.s2]);
      assert.equal(gapsFromCambridge18.body.total, 1);

      assert.equal((await api.get('/sections?questionType=NOT_A_TYPE')).status, 400);
    });

    test('PR-11 liệt kê lượt dở mới nhất trước; nộp xong thì biến mất', async () => {
      testAttempt = (await other.post('/attempts', { practiceTestId: listeningTest })).body.id;
      await new Promise((resolve) => setTimeout(resolve, 10));
      sectionAttempt = (await other.post('/attempts', { sectionId: ids.s1 })).body.id;

      const active = await other.get('/attempts/active');
      assert.equal(active.status, 200);
      assert.deepEqual(active.body.items.map((item: any) => item.id), [sectionAttempt, testAttempt]);

      const [section, test] = active.body.items;
      assert.equal(section.mode, 'SECTION');
      assert.equal(section.deadlineAt, null);
      assert.deepEqual(section.target, { id: ids.s1, title: 'The World Cup ball', part: 1, practiceTestTitle: 'Cambridge Test 1' });
      assert.equal(test.mode, 'TEST');
      assert.equal(test.skill, 'LISTENING');
      assert.ok(test.deadlineAt);

      assert.equal((await request(app).get(`${base}/attempts/active`)).status, 401);
    });

    test('lượt làm trả id bộ đề hoặc section; transcript chỉ có khi xem lại sau khi nộp', async () => {
      const inProgress = await other.get(`/attempts/${testAttempt}`);
      assert.equal(inProgress.body.practiceTestId, listeningTest);
      assert.equal(inProgress.body.sectionId, null);
      assert.equal('transcript' in inProgress.body.content.sections[0], false);
      assert.deepEqual(inProgress.body.content.sections[0].groups[0].content, { text: 'Hotel: {{1}}' });

      const [[questionId]] = await questionIdsOf(listeningSection);
      const result = await other.post(`/attempts/${testAttempt}/submit`, { answers: [{ questionId, answer: { text: 'kingston' } }], annotations: [] });
      assert.equal(result.status, 200);
      assert.equal(result.body.content.sections[0].transcript, 'The hotel is called Kingston.');

      const section = await other.post(`/attempts/${sectionAttempt}/submit`, { answers: [], annotations: [] });
      assert.equal(section.body.sectionId, ids.s1);
      assert.equal(section.body.content.sections[0].transcript, null);

      assert.deepEqual((await other.get('/attempts/active')).body.items, []);
    });

    test('lịch sử lọc theo tên đề (cả tên bộ đề chứa section), theo bộ đề, theo section', async () => {
      const ids_ = async (query: string) => (await other.get(`/attempts?${query}`)).body.items.map((item: any) => item.id);

      assert.deepEqual(await ids_('q=cambridge%2019'), [testAttempt]);
      assert.deepEqual(await ids_('q=world%20cup'), [sectionAttempt]);
      assert.deepEqual(await ids_('q=Cambridge%20Test%201'), [sectionAttempt]);
      assert.deepEqual(await ids_(`practiceTestId=${listeningTest}`), [testAttempt]);
      assert.deepEqual(await ids_(`sectionId=${ids.s1}`), [sectionAttempt]);
      assert.deepEqual(await ids_('skill=READING&q=hotel'), []);

      const filtered = await other.get('/attempts?skill=LISTENING');
      assert.equal(filtered.body.total, 1);
    });
  });

  describe('PR-08 đúng/sai/bỏ trống và PR-12 phân tích', () => {
    let learner = as('');
    const sections = { part1: '', part2: '', standalone: '' };
    let testId = '';

    before(async () => {
      await prisma.user.deleteMany({ where: { email: 'pr-analysis@example.test' } });
      const user = await prisma.user.create({ data: { email: 'pr-analysis@example.test', passwordHash: 'x' } });
      learner = as(`bandup_access=${await createAccessToken(user.id)}`);

      const test = await prisma.practiceTest.create({ data: { skill: 'READING', title: 'Analysis Test', status: 'ACTIVE' } });
      testId = test.id;
      const section = (sectionOrder: number | null, groups: object[]) => prisma.practiceSection.create({
        data: {
          practiceTestId: sectionOrder ? test.id : null, sectionOrder, skill: 'READING', title: `Analysis ${sectionOrder ?? 'standalone'}`,
          contentText: 'Text.', status: 'ACTIVE', groups: { create: groups as never },
        },
      });

      sections.part1 = (await section(1, [
        { groupOrder: 1, questionType: 'TRUE_FALSE_NOT_GIVEN', instruction: 'T/F/NG', questions: { create: [
          { questionOrder: 1, content: 'S1', questionData: {}, answerData: { value: 'TRUE' } },
          { questionOrder: 2, content: 'S2', questionData: {}, answerData: { value: 'TRUE' } },
        ] } },
        { groupOrder: 2, questionType: 'MULTIPLE_CHOICE_MULTIPLE', instruction: 'Choose TWO', questions: { create: [{
          questionOrder: 1, content: 'Which two?', answerData: { keys: ['A', 'C'] },
          questionData: { options: [{ key: 'A', text: 'a' }, { key: 'B', text: 'b' }, { key: 'C', text: 'c' }], selectCount: 2 },
        }] } },
      ])).id;
      sections.part2 = (await section(2, [
        { groupOrder: 1, questionType: 'GAP_FILLING', instruction: 'One word', questions: { create: [
          { questionOrder: 1, content: 'G1', questionData: {}, answerData: { accepted: ['x'] } },
          { questionOrder: 2, content: 'G2', questionData: {}, answerData: { accepted: ['x'] } },
        ] } },
      ])).id;
      sections.standalone = (await section(null, [
        { groupOrder: 1, questionType: 'YES_NO_NOT_GIVEN', instruction: 'Y/N/NG', questions: { create: [
          { questionOrder: 1, content: 'Claim', questionData: {}, answerData: { value: 'NO' } },
        ] } },
      ])).id;
    });

    async function submit(target: object, answers: (ids: string[][][]) => object[]) {
      const started = await learner.post('/attempts', target);
      const ids = [await questionIdsOf(sections.part1), await questionIdsOf(sections.part2), await questionIdsOf(sections.standalone)];
      const result = await learner.post(`/attempts/${started.body.id}/submit`, { answers: answers(ids), annotations: [] });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return started.body.id as string;
    }

    test('PR-08: mỗi lượt có đúng, sai, bỏ trống tính theo units', async () => {
      const fullTest = await submit({ practiceTestId: testId }, ([[tfng, [mcm]], [gaps]]) => [
        { questionId: tfng[0], answer: { value: 'TRUE' } },
        { questionId: mcm, answer: { keys: ['A', 'B'] } },
        { questionId: gaps[0], answer: { text: 'x' } },
        { questionId: gaps[1], answer: { text: 'y' } },
      ]);
      await submit({ sectionId: sections.part2 }, ([, [gaps]]) => [{ questionId: gaps[1], answer: { text: 'x' } }]);
      await submit({ sectionId: sections.standalone }, ([, , [[claim]]]) => [{ questionId: claim, answer: { value: 'YES' } }]);
      await learner.post('/attempts', { sectionId: sections.standalone });

      const history = await learner.get('/attempts?pageSize=10');
      assert.equal(history.status, 200);
      assert.equal(history.body.total, 3, 'lượt dở không có trong lịch sử');
      const row = history.body.items.find((item: { id: string }) => item.id === fullTest);
      assert.deepEqual(
        { score: row.score, maxScore: row.maxScore, correct: row.correct, incorrect: row.incorrect, unanswered: row.unanswered },
        { score: 3, maxScore: 6, correct: 3, incorrect: 2, unanswered: 1 },
      );
      for (const item of history.body.items) {
        assert.equal(item.correct + item.incorrect + item.unanswered, item.maxScore);
      }
    });

    test('PR-12: gom theo dạng câu và theo part, dạng yếu nhất trước, part lẻ cuối cùng', async () => {
      const response = await learner.get('/attempts/analysis?skill=READING');
      assert.equal(response.status, 200);
      assert.equal(response.body.attempts, 3);

      const byType = Object.fromEntries(response.body.questionTypes.map((row: { questionType: string }) => [row.questionType, row]));
      assert.equal(response.body.questionTypes[0].questionType, 'YES_NO_NOT_GIVEN');
      assert.deepEqual(byType.YES_NO_NOT_GIVEN, { questionType: 'YES_NO_NOT_GIVEN', total: 1, correct: 0, incorrect: 1, unanswered: 0, accuracy: 0 });
      assert.deepEqual(byType.MULTIPLE_CHOICE_MULTIPLE, { questionType: 'MULTIPLE_CHOICE_MULTIPLE', total: 2, correct: 1, incorrect: 1, unanswered: 0, accuracy: 0.5 });
      assert.deepEqual(byType.TRUE_FALSE_NOT_GIVEN, { questionType: 'TRUE_FALSE_NOT_GIVEN', total: 2, correct: 1, incorrect: 0, unanswered: 1, accuracy: 0.5 });
      assert.deepEqual(byType.GAP_FILLING, { questionType: 'GAP_FILLING', total: 4, correct: 2, incorrect: 1, unanswered: 1, accuracy: 0.5 });

      assert.deepEqual(response.body.parts, [
        { part: 1, total: 4, correct: 2, incorrect: 1, unanswered: 1, accuracy: 0.5 },
        { part: 2, total: 4, correct: 2, incorrect: 1, unanswered: 1, accuracy: 0.5 },
        { part: null, total: 1, correct: 0, incorrect: 1, unanswered: 0, accuracy: 0 },
      ]);
    });

    test('PR-12: kỹ năng chưa làm thì rỗng; thiếu hoặc sai skill → 400; khách → 401', async () => {
      assert.deepEqual((await learner.get('/attempts/analysis?skill=LISTENING')).body, { skill: 'LISTENING', attempts: 0, questionTypes: [], parts: [] });
      assert.equal((await learner.get('/attempts/analysis')).status, 400);
      assert.equal((await learner.get('/attempts/analysis?skill=WRITING')).status, 400);
      assert.equal((await request(app).get(`${base}/attempts/analysis?skill=READING`)).status, 401);
    });
  });
}
