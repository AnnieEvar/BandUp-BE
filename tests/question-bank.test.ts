/*
 * Integration test cho question bank, chạy trên PostgreSQL THẬT (không mock),
 * vì cần kiểm tra transaction, ràng buộc UNIQUE/CHECK và trigger.
 *
 * Chạy: đặt TEST_DATABASE_URL trỏ tới database test (ví dụ bandup_test) rồi `npm test`.
 * Các bảng question bank của database test bị xóa sạch mỗi lần chạy.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test('question bank integration tests', { skip: 'TEST_DATABASE_URL is not set' }, () => {});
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

  const files = new MemoryObjectStorage();
  const audioKey = 'audio/00000000-0000-4000-8000-000000000001.mp3';
  files.put(audioKey, 1000, 'audio/mpeg');
  useStorageForTests(files);

  const base = '/api/v1/admin';
  const origin = 'http://localhost:3000';
  let cookie = '';

  const api = {
    get: (path: string) => request(app).get(base + path).set('Cookie', cookie),
    post: (path: string, body?: object) => request(app).post(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    put: (path: string, body: object) => request(app).put(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    patch: (path: string, body: object) => request(app).patch(base + path).set('Cookie', cookie).set('Origin', origin).send(body),
    delete: (path: string) => request(app).delete(base + path).set('Cookie', cookie).set('Origin', origin),
  };

  const tfng = (content: string, value = 'TRUE') => ({ content, questionData: {}, answerData: { value } });
  const tfngGroup = (count: number) => ({
    questionType: 'TRUE_FALSE_NOT_GIVEN',
    instruction: 'Do the statements agree with the passage?',
    questions: Array.from({ length: count }, (_, index) => tfng(`Statement ${index + 1}`)),
  });
  const createReading = (title: string, groups: object[] = []) =>
    api.post('/practice-sections', { title, skill: 'READING', contentText: 'A passage.', groups });
  const errorCode = (response: request.Response) => response.body.error?.code;

  before(async () => {
    await prisma.practiceAttempt.deleteMany();
    await prisma.question.deleteMany();
    await prisma.questionGroup.deleteMany();
    await prisma.practiceSection.deleteMany();
    await prisma.practiceTest.deleteMany();
    await prisma.user.deleteMany({ where: { email: 'qb-admin@example.test' } });
    const admin = await prisma.user.create({ data: { email: 'qb-admin@example.test', passwordHash: 'x', role: 'ADMIN' } });
    cookie = `bandup_access=${await createAccessToken(admin.id)}`;
  });

  after(() => prisma.$disconnect());

  describe('Luồng 1: tạo section kèm cả cây câu hỏi (QB-09)', () => {
    test('lưu theo thứ tự trong body, section là DRAFT, tính units', async () => {
      const response = await createReading('Passage 1', [
        tfngGroup(2),
        {
          questionType: 'MULTIPLE_CHOICE_MULTIPLE',
          instruction: 'Choose TWO letters.',
          questions: [{
            content: 'Which TWO benefits are mentioned?',
            questionData: { options: [{ key: 'A', text: 'Cost' }, { key: 'B', text: 'Speed' }, { key: 'C', text: 'Safety' }], selectCount: 2 },
            answerData: { keys: ['A', 'C'] },
          }],
        },
      ]);

      assert.equal(response.status, 201);
      assert.equal(response.body.status, 'DRAFT');
      assert.equal(response.body.editMode, 'FULL');
      assert.deepEqual(response.body.groups.map((group: any) => group.groupOrder), [1, 2]);
      assert.equal(response.body.totalUnits, 4);
    });

    test('400 khi sai hình dạng theo questionType, chỉ rõ đường dẫn', async () => {
      const response = await createReading('Bad', [{ ...tfngGroup(0), questions: [tfng('x', 'YES')] }]);
      assert.equal(response.status, 400);
      assert.equal(response.body.error.details[0].path, 'groups.0.questions.0.answerData.value');
    });

    test('400 khi đáp án không có trong options, chỉ rõ đường dẫn, và không lưu gì', async () => {
      const countBefore = await prisma.practiceSection.count();
      const response = await createReading('Bad', [{
        questionType: 'MULTIPLE_CHOICE_SINGLE',
        instruction: 'Choose one.',
        questions: [{ content: 'Pick', questionData: { options: [{ key: 'A', text: 'x' }, { key: 'B', text: 'y' }] }, answerData: { key: 'D' } }],
      }]);
      assert.equal(response.status, 400);
      assert.equal(response.body.error.details[0].path, 'groups.0.questions.0.answerData.key');
      assert.equal(await prisma.practiceSection.count(), countBefore);
    });

    test('400 khi gửi trường lạ (status), 422 khi READING thiếu passage', async () => {
      assert.equal((await api.post('/practice-sections', { title: 'x', skill: 'READING', contentText: 'p', status: 'ACTIVE' })).status, 400);
      const missing = await api.post('/practice-sections', { title: 'x', skill: 'READING' });
      assert.equal(missing.status, 422);
      assert.equal(missing.body.error.details[0].path, 'contentText');
    });
  });

  describe('Luồng 2: section độc lập DRAFT → ACTIVE → INACTIVE (bảo trì) → ACTIVE', () => {
    let sectionId = '';
    let groupId = '';
    let questionId = '';
    let otherQuestionId = '';

    test('DRAFT: sửa thoải mái; chưa đủ điều kiện thì không publish được', async () => {
      const created = await createReading('Standalone', [{ ...tfngGroup(0) }]);
      sectionId = created.body.id;
      groupId = created.body.groups[0].id;

      const refused = await api.put(`/practice-sections/${sectionId}/status`, { status: 'ACTIVE' });
      assert.equal(refused.status, 422);
      assert.equal(refused.body.error.details[0].code, 'GROUP_HAS_NO_QUESTIONS');

      const added = await api.post(`/question-groups/${groupId}/questions`, tfng('The author agrees.'));
      questionId = added.body.groups[0].questions[0].id;
      const other = await api.post(`/practice-sections/${sectionId}/groups`, {
        questionType: 'OTHER',
        instruction: 'Write two letters.',
        questions: [{ content: 'Which two?', questionData: {}, answerData: { mode: 'MULTI_KEY', keys: ['A', 'B'] } }],
      });
      otherQuestionId = other.body.groups[1].questions[0].id;
      assert.equal(other.body.totalUnits, 3);
    });

    test('không thể đặt lại DRAFT, không thể DRAFT → INACTIVE', async () => {
      assert.equal((await api.put(`/practice-sections/${sectionId}/status`, { status: 'DRAFT' })).status, 400);
      const skip = await api.put(`/practice-sections/${sectionId}/status`, { status: 'INACTIVE' });
      assert.equal(errorCode(skip), 'INVALID_STATUS_TRANSITION');
    });

    test('ACTIVE: không được sửa gì (409 CONTENT_ACTIVE)', async () => {
      const published = await api.put(`/practice-sections/${sectionId}/status`, { status: 'ACTIVE' });
      assert.equal(published.body.status, 'ACTIVE');
      assert.equal(published.body.editMode, 'NONE');

      assert.equal(errorCode(await api.patch(`/questions/${questionId}`, { answerData: { value: 'FALSE' } })), 'CONTENT_ACTIVE');
      assert.equal(errorCode(await api.patch(`/practice-sections/${sectionId}`, { title: 'x' })), 'CONTENT_ACTIVE');
      assert.equal(errorCode(await api.delete(`/practice-sections/${sectionId}`)), 'STATUS_CONFLICT');
    });

    test('INACTIVE (bảo trì): sửa chữ, đáp án, explanation được; đổi cấu trúc thì không', async () => {
      const hidden = await api.put(`/practice-sections/${sectionId}/status`, { status: 'INACTIVE' });
      assert.equal(hidden.body.editMode, 'CONTENT_ONLY');

      const fixed = await api.patch(`/questions/${questionId}`, { content: 'The author disagrees.', answerData: { value: 'FALSE' }, explanation: 'Line 3.' });
      assert.equal(fixed.status, 200);
      assert.deepEqual(fixed.body.groups[0].questions[0].answerData, { value: 'FALSE' });
      assert.equal((await api.patch(`/practice-sections/${sectionId}`, { contentText: 'Typo fixed.' })).status, 200);

      assert.equal(errorCode(await api.post(`/question-groups/${groupId}/questions`, tfng('New'))), 'STRUCTURE_LOCKED');
      assert.equal(errorCode(await api.delete(`/questions/${questionId}`)), 'STRUCTURE_LOCKED');
      assert.equal(errorCode(await api.patch(`/question-groups/${groupId}`, { questionType: 'YES_NO_NOT_GIVEN' })), 'STRUCTURE_LOCKED');

      // Đổi key A,B → A,C được (vẫn 2 câu); thêm key thứ 3 thì đổi số câu → bị chặn.
      assert.equal((await api.patch(`/questions/${otherQuestionId}`, { answerData: { mode: 'MULTI_KEY', keys: ['A', 'C'] } })).status, 200);
      const moreKeys = await api.patch(`/questions/${otherQuestionId}`, { answerData: { mode: 'MULTI_KEY', keys: ['A', 'B', 'C'] } });
      assert.equal(errorCode(moreKeys), 'STRUCTURE_LOCKED');
    });

    test('công bố lại sau bảo trì', async () => {
      const republished = await api.put(`/practice-sections/${sectionId}/status`, { status: 'ACTIVE' });
      assert.equal(republished.status, 200);
      assert.equal(republished.body.status, 'ACTIVE');
    });
  });

  describe('Luồng 3: bộ đề READING — ráp, công bố, bảo trì', () => {
    let testId = '';
    const sectionIds: string[] = [];

    test('DRAFT: gắn 3 section, đổi thứ tự, gỡ section giữa thì thứ tự dồn lại', async () => {
      testId = (await api.post('/practice-tests', { title: 'Reading Test 1', skill: 'READING' })).body.id;

      for (const title of ['S1', 'S2', 'S3']) {
        const section = await createReading(title, [tfngGroup(13)]);
        sectionIds.push(section.body.id);
        assert.equal((await api.put(`/practice-sections/${section.body.id}/placement`, { practiceTestId: testId })).status, 200);
      }

      const reversed = [...sectionIds].reverse();
      const reordered = await api.put(`/practice-tests/${testId}/section-order`, { sectionIds: reversed });
      assert.deepEqual(reordered.body.sections.map((s: any) => s.id), reversed);
      assert.equal(errorCode(await api.put(`/practice-tests/${testId}/section-order`, { sectionIds: reversed.slice(1) })), 'ORDER_SET_MISMATCH');

      await api.put(`/practice-sections/${reversed[1]}/placement`, { practiceTestId: null });
      const detail = await api.get(`/practice-tests/${testId}`);
      assert.deepEqual(detail.body.sections.map((s: any) => s.sectionOrder), [1, 2]);
      await api.put(`/practice-sections/${reversed[1]}/placement`, { practiceTestId: testId });
    });

    test('bộ đề đủ → TEST_FULL; khác skill → SKILL_MISMATCH; section trong bộ đề không tự đổi trạng thái', async () => {
      const extra = await createReading('S4', [tfngGroup(1)]);
      assert.equal(errorCode(await api.put(`/practice-sections/${extra.body.id}/placement`, { practiceTestId: testId })), 'TEST_FULL');

      const listening = await api.post('/practice-sections', { title: 'L', skill: 'LISTENING', audioUrl: files.publicUrl(audioKey) });
      assert.equal(errorCode(await api.put(`/practice-sections/${listening.body.id}/placement`, { practiceTestId: testId })), 'SKILL_MISMATCH');

      assert.equal(errorCode(await api.put(`/practice-sections/${sectionIds[0]}/status`, { status: 'ACTIVE' })), 'SECTION_ATTACHED');
    });

    test('39 câu → 422; thêm 1 câu → công bố: bộ đề và mọi section cùng ACTIVE', async () => {
      const refused = await api.put(`/practice-tests/${testId}/status`, { status: 'ACTIVE' });
      assert.deepEqual(refused.body.error.details.map((d: any) => d.code), ['QUESTION_COUNT_INVALID']);

      const section = await api.get(`/practice-sections/${sectionIds[0]}`);
      await api.post(`/question-groups/${section.body.groups[0].id}/questions`, tfng('Statement 14'));

      const published = await api.put(`/practice-tests/${testId}/status`, { status: 'ACTIVE' });
      assert.equal(published.status, 200);
      assert.equal(published.body.totalUnits, 40);
      assert.ok(published.body.sections.every((s: any) => s.status === 'ACTIVE'));
    });

    test('bộ đề ACTIVE: không sửa được section bên trong', async () => {
      const section = await api.get(`/practice-sections/${sectionIds[0]}`);
      assert.equal(section.body.editMode, 'NONE');
      const questionId = section.body.groups[0].questions[0].id;
      assert.equal(errorCode(await api.patch(`/questions/${questionId}`, { answerData: { value: 'FALSE' } })), 'CONTENT_ACTIVE');
    });

    test('bảo trì: ẩn bộ đề thì ẩn cả section; sửa đáp án được, gỡ/đổi thứ tự/thêm câu thì không', async () => {
      const hidden = await api.put(`/practice-tests/${testId}/status`, { status: 'INACTIVE' });
      assert.ok(hidden.body.sections.every((s: any) => s.status === 'INACTIVE'));
      assert.equal(hidden.body.editMode, 'CONTENT_ONLY');

      const section = await api.get(`/practice-sections/${sectionIds[0]}`);
      assert.equal(section.body.editMode, 'CONTENT_ONLY');
      const questionId = section.body.groups[0].questions[0].id;
      assert.equal((await api.patch(`/questions/${questionId}`, { answerData: { value: 'NOT_GIVEN' } })).status, 200);
      assert.equal((await api.patch(`/practice-tests/${testId}`, { title: 'Reading Test 1 (fixed)' })).status, 200);

      assert.equal(errorCode(await api.post(`/question-groups/${section.body.groups[0].id}/questions`, tfng('x'))), 'STRUCTURE_LOCKED');
      assert.equal(errorCode(await api.put(`/practice-sections/${sectionIds[0]}/placement`, { practiceTestId: null })), 'STRUCTURE_LOCKED');
      assert.equal(errorCode(await api.put(`/practice-tests/${testId}/section-order`, { sectionIds })), 'STRUCTURE_LOCKED');

      const republished = await api.put(`/practice-tests/${testId}/status`, { status: 'ACTIVE' });
      assert.ok(republished.body.sections.every((s: any) => s.status === 'ACTIVE'));
    });
  });

  describe('Luồng 4: xóa và khôi phục', () => {
    test('section DRAFT bị xóa hẳn', async () => {
      const section = await createReading('Draft to delete', [tfngGroup(2)]);
      assert.equal((await api.delete(`/practice-sections/${section.body.id}`)).status, 204);
      assert.equal((await api.get(`/practice-sections/${section.body.id}`)).status, 404);
    });

    test('section đã công bố bị xóa mềm, ẩn khỏi danh sách, khôi phục về INACTIVE', async () => {
      const section = await createReading('Published to delete', [tfngGroup(1)]);
      const id = section.body.id;
      await api.put(`/practice-sections/${id}/status`, { status: 'ACTIVE' });
      await api.put(`/practice-sections/${id}/status`, { status: 'INACTIVE' });

      assert.equal((await api.delete(`/practice-sections/${id}`)).status, 204);
      assert.equal(errorCode(await api.patch(`/practice-sections/${id}`, { title: 'x' })), 'RESOURCE_DELETED');
      const list = await api.get('/practice-sections?pageSize=100');
      assert.ok(!list.body.items.some((item: any) => item.id === id));
      assert.ok((await api.get('/practice-sections?pageSize=100&includeDeleted=true')).body.items.some((item: any) => item.id === id));

      const restored = await api.post(`/practice-sections/${id}/restore`);
      assert.equal(restored.body.status, 'INACTIVE');
      assert.equal(restored.body.deletedAt, null);
      assert.equal(errorCode(await api.post(`/practice-sections/${id}/restore`)), 'RESOURCE_NOT_DELETED');
    });

    test('section đang gắn bộ đề không xóa được', async () => {
      const section = await createReading('Attached', [tfngGroup(1)]);
      const testId = (await api.post('/practice-tests', { title: 'Holder', skill: 'READING' })).body.id;
      await api.put(`/practice-sections/${section.body.id}/placement`, { practiceTestId: testId });
      assert.equal(errorCode(await api.delete(`/practice-sections/${section.body.id}`)), 'SECTION_ATTACHED');

      // Bộ đề DRAFT bị xóa hẳn, section quay về ngân hàng.
      assert.equal((await api.delete(`/practice-tests/${testId}`)).status, 204);
      const back = await api.get(`/practice-sections/${section.body.id}`);
      assert.equal(back.body.practiceTest, null);
    });

    test('DB từ chối dòng đã xóa mà vẫn ACTIVE (CHECK constraint)', async () => {
      const row = await prisma.practiceTest.create({ data: { title: 'x', skill: 'READING' } });
      await assert.rejects(prisma.practiceTest.update({ where: { id: row.id }, data: { status: 'ACTIVE', deletedAt: new Date() } }));
    });
  });

  describe('Luồng 5: input biên', () => {
    test('id sai định dạng → 400, không tồn tại → 404, phân trang', async () => {
      assert.equal(errorCode(await api.get('/practice-sections/abc')), 'VALIDATION_FAILED');
      assert.equal((await api.get('/practice-sections/3f0c6f5e-7d2a-4b8e-9c1d-2a3b4c5d6e7f')).status, 404);

      const page = await api.get('/practice-tests?page=1&pageSize=1');
      assert.deepEqual(Object.keys(page.body).sort(), ['items', 'page', 'pageSize', 'total']);
      assert.equal(page.body.items.length, 1);
    });
  });

  describe('Source, transcript và ô trống {{n}}', () => {
    test('bộ đề có source; sửa được; chuỗi rỗng → 400', async () => {
      const created = await api.post('/practice-tests', { title: 'Source test', skill: 'READING', source: 'Cambridge 18' });
      assert.equal(created.status, 201);
      assert.equal(created.body.source, 'Cambridge 18');

      const edited = await api.patch(`/practice-tests/${created.body.id}`, { source: null });
      assert.equal(edited.body.source, null);
      assert.equal((await api.post('/practice-tests', { title: 'x', skill: 'READING', source: '  ' })).status, 400);
    });

    test('transcript chỉ cho LISTENING', async () => {
      const listening = await api.post('/practice-sections', {
        title: 'Part 1', skill: 'LISTENING', audioUrl: `https://storage.test/${audioKey}`, transcript: 'Woman: Hello.',
      });
      assert.equal(listening.status, 201);
      assert.equal(listening.body.transcript, 'Woman: Hello.');

      const reading = await api.post('/practice-sections', { title: 'P', skill: 'READING', contentText: 'A passage.', transcript: 'No.' });
      assert.equal(reading.status, 422);
      assert.equal(reading.body.error.details[0].path, 'transcript');
    });

    test('{{n}} sai số câu hoặc lặp lại → publishCheck báo BLANK_MARKER_INVALID; đúng thì không', async () => {
      const gaps = (text: string) => ({
        questionType: 'GAP_FILLING',
        instruction: 'ONE WORD ONLY.',
        content: { rows: [{ text }] },
        questions: [
          { content: 'Gap 1', questionData: {}, answerData: { accepted: ['a'] } },
          { content: 'Gap 2', questionData: {}, answerData: { accepted: ['b'] } },
        ],
      });

      const wrong = await createReading('Markers wrong', [gaps('The {{1}} and the {{3}}.')]);
      const codes = wrong.body.publishCheck.issues.map((issue: { code: string }) => issue.code);
      assert.deepEqual(codes, ['BLANK_MARKER_INVALID']);
      assert.equal(wrong.body.publishCheck.issues[0].path, 'groups.0.content');

      const twice = await createReading('Markers twice', [gaps('{{1}} {{1}} {{2}}')]);
      assert.equal(twice.body.publishCheck.ready, false);

      const right = await createReading('Markers right', [gaps('The {{ 1 }} and the {{2}}.')]);
      assert.equal(right.body.publishCheck.ready, true);
    });
  });

  describe('QB-38: import cả bộ đề', () => {
    const passage = (index: number, count: number) => ({
      title: `Passage ${index}`,
      contentText: `Passage ${index} text.`,
      groups: [tfngGroup(count)],
    });
    const readingTest = (sections: object[]) => ({ title: 'Imported Reading', skill: 'READING', source: 'Cambridge 17', sections });
    const countTests = () => prisma.practiceTest.count({ where: { title: 'Imported Reading' } });

    test('dryRun: hợp lệ → 200 kèm publishCheck, không lưu gì', async () => {
      const response = await api.post('/practice-tests/import?dryRun=true', readingTest([passage(1, 13), passage(2, 13), passage(3, 14)]));
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, { valid: true, publishCheck: { ready: true, issues: [] } });
      assert.equal(await countTests(), 0);
    });

    test('import thật: một bộ đề DRAFT, đúng thứ tự part, công bố được ngay', async () => {
      const response = await api.post('/practice-tests/import', readingTest([passage(1, 13), passage(2, 13), passage(3, 14)]));
      assert.equal(response.status, 201);
      assert.equal(response.body.status, 'DRAFT');
      assert.equal(response.body.source, 'Cambridge 17');
      assert.deepEqual(response.body.sections.map((section: { title: string }) => section.title), ['Passage 1', 'Passage 2', 'Passage 3']);
      assert.equal(response.body.totalUnits, 40);
      assert.equal(response.body.publishCheck.ready, true);

      const published = await api.put(`/practice-tests/${response.body.id}/status`, { status: 'ACTIVE' });
      assert.equal(published.status, 200);
      await api.put(`/practice-tests/${response.body.id}/status`, { status: 'INACTIVE' });
      await prisma.practiceTest.update({ where: { id: response.body.id }, data: { title: 'Imported and published' } });
    });

    test('đề chưa đủ vẫn import được; publishCheck nói còn thiếu gì', async () => {
      const response = await api.post('/practice-tests/import', readingTest([passage(1, 5)]));
      assert.equal(response.status, 201);
      const codes = response.body.publishCheck.issues.map((issue: { code: string }) => issue.code);
      assert.deepEqual(codes.sort(), ['QUESTION_COUNT_INVALID', 'SECTION_COUNT_INVALID']);
    });

    test('422 liệt kê mọi lỗi nghiệp vụ, không lưu gì', async () => {
      const before = await countTests();
      const response = await api.post('/practice-tests/import', readingTest([
        passage(1, 1),
        { title: 'No passage', groups: [] },
        { ...passage(3, 1), transcript: 'Not for reading' },
        passage(4, 1),
      ]));
      assert.equal(response.status, 422);
      assert.equal(errorCode(response), 'BUSINESS_RULE_VIOLATION');
      const paths = response.body.error.details.map((detail: { path: string }) => detail.path);
      assert.deepEqual(paths, ['sections', 'sections.1.contentText', 'sections.2.transcript']);
      assert.equal(await countTests(), before);
    });

    test('400 trỏ đúng đường dẫn câu hỏi sai; file media chưa upload → 422 MEDIA_INVALID; đều không lưu gì', async () => {
      const before = await prisma.practiceTest.count();
      const badAnswer = readingTest([{ ...passage(1, 1), groups: [{ ...tfngGroup(1), questions: [tfng('S', 'MAYBE')] }] }]);
      const invalid = await api.post('/practice-tests/import', badAnswer);
      assert.equal(invalid.status, 400);
      assert.ok(invalid.body.error.details.some((detail: { path: string }) => detail.path.startsWith('sections.0.groups.0')));

      const missingAudio = await api.post('/practice-tests/import', {
        title: 'Imported Listening', skill: 'LISTENING',
        sections: [{ title: 'Part 1', audioUrl: 'https://storage.test/audio/99999999-9999-4999-8999-999999999999.mp3', groups: [] }],
      });
      assert.equal(missingAudio.status, 422);
      assert.equal(errorCode(missingAudio), 'MEDIA_INVALID');
      assert.equal(missingAudio.body.error.details[0].path, 'sections.0.audioUrl');

      assert.equal(await prisma.practiceTest.count(), before);
    });
  });
}
