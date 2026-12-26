import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { mailer, type MailMessage } from '../../../shared/mail/mailer.js';
import { checkEvidenceFiles, createEvidenceDownloadUrl, createEvidenceUploads } from '../../media/domain/media.service.js';
import {
  decideApplication,
  findApplicationForAdmin,
  findApplications,
  findApplicationsOfUser,
  findLatestStatus,
  insertApplication,
  type ApplicationFilter,
  type EvidenceFile,
} from '../data-access/teacher-application.repository.js';

type ApplicationInput = {
  certificateName: string;
  introduction: string;
  files: { key: string; name: string; kind?: string }[];
};

type Decision = { decision: 'APPROVED' } | { decision: 'REJECTED'; reason: string };

type StoredApplication = {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  certificateName: string;
  introduction: string;
  evidence: unknown;
  decisionReason: string | null;
  createdAt: Date;
  decidedAt: Date | null;
};

function checkCanApply(latestStatus: string | null) {
  if (latestStatus === 'PENDING') {
    throw new AppError(409, 'APPLICATION_PENDING', 'An application is already waiting for review');
  }
  if (latestStatus === 'APPROVED') {
    throw new AppError(409, 'ALREADY_APPROVED', 'This account is already a verified teacher');
  }
}

function applicationView(application: StoredApplication) {
  return {
    id: application.id,
    status: application.status,
    certificateName: application.certificateName,
    introduction: application.introduction,
    files: application.evidence as EvidenceFile[],
    decisionReason: application.decisionReason,
    createdAt: application.createdAt,
    decidedAt: application.decidedAt,
  };
}

function historyItem(application: Pick<StoredApplication, 'id' | 'status' | 'decisionReason' | 'createdAt' | 'decidedAt'>) {
  return {
    id: application.id,
    status: application.status,
    decisionReason: application.decisionReason,
    createdAt: application.createdAt,
    decidedAt: application.decidedAt,
  };
}

export async function createApplicationUploads(userId: string, files: { contentType: string }[]) {
  checkCanApply(await findLatestStatus(userId));
  return createEvidenceUploads(userId, files);
}

export async function submitApplication(userId: string, input: ApplicationInput) {
  checkCanApply(await findLatestStatus(userId));

  const keys = input.files.map(({ key }) => key);
  const repeated = keys.flatMap((key, index) => (keys.indexOf(key) !== index ? [{ path: `files.${index}.key`, message: 'The same file is listed twice' }] : []));
  if (repeated.length > 0) throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', repeated);

  const stored = await checkEvidenceFiles(userId, keys.map((key, index) => ({ key, path: `files.${index}.key` })));
  const evidence = input.files.map((file, index) => ({
    key: file.key,
    name: file.name,
    kind: file.kind ?? 'OTHER',
    contentType: stored[index].contentType,
    size: stored[index].size,
  }));

  const application = await insertApplication(userId, input.certificateName, input.introduction, evidence);
  if (!application) throw new AppError(409, 'APPLICATION_PENDING', 'An application is already waiting for review');

  return getMyApplication(userId);
}

export async function getMyApplication(userId: string) {
  const [latest, ...older] = await findApplicationsOfUser(userId);
  if (!latest) throw new AppError(404, 'NOT_FOUND', 'No teacher application yet');

  return { ...applicationView(latest), history: older.map(historyItem) };
}

export async function listApplications(filter: ApplicationFilter, page: number, pageSize: number) {
  const { items, total } = await findApplications(filter, page, pageSize);

  return {
    items: items.map(({ user, ...application }) => ({
      id: application.id,
      status: application.status,
      certificateName: application.certificateName,
      applicant: { id: user.id, displayName: user.displayName, email: user.email },
      fileCount: (application.evidence as EvidenceFile[]).length,
      submissionCount: user._count.teacherApplications,
      createdAt: application.createdAt,
      decidedAt: application.decidedAt,
    })),
    page,
    pageSize,
    total,
  };
}

export async function getApplicationForAdmin(id: string) {
  const application = await findApplicationForAdmin(id);
  if (!application) throw new AppError(404, 'NOT_FOUND', 'Teacher application not found');

  const { files, ...view } = applicationView(application);
  return {
    ...view,
    files: await Promise.all(files.map(async (file) => ({ ...file, downloadUrl: await createEvidenceDownloadUrl(file.key) }))),
    applicant: application.user,
    history: application.history.map(historyItem),
  };
}

export async function decide(id: string, decision: Decision) {
  const application = await findApplicationForAdmin(id);
  if (!application) throw new AppError(404, 'NOT_FOUND', 'Teacher application not found');

  const changed = await decideApplication(
    id,
    application.userId,
    decision.decision === 'APPROVED' ? { status: 'APPROVED' } : { status: 'REJECTED', reason: decision.reason },
  );
  if (!changed) throw new AppError(409, 'APPLICATION_DECIDED', 'This application has already been decided');

  if (application.user.status === 'ACTIVE') {
    const reason = decision.decision === 'REJECTED' ? decision.reason : null;
    void mailer.send(decisionEmail(application.user.email, reason)).catch((error: unknown) => {
      console.error('Teacher application email failed', error);
    });
  }

  return getApplicationForAdmin(id);
}

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function decisionEmail(to: string, rejectionReason: string | null): MailMessage {
  const link = `${env.mail.appUrl}/application-status`;

  if (rejectionReason === null) {
    return {
      to,
      subject: 'Hồ sơ giáo viên BandUp đã được duyệt',
      text: ['Xin chào,', '', 'Hồ sơ giáo viên của bạn đã được duyệt. Bạn có thể bắt đầu chấm bài trên BandUp:', link, '', 'BandUp'].join('\n'),
      html: `<p>Xin chào,</p>
<p>Hồ sơ giáo viên của bạn đã được duyệt. Bạn có thể bắt đầu chấm bài trên BandUp.</p>
<p><a href="${link}">Mở BandUp</a></p>
<p>BandUp</p>`,
    };
  }

  return {
    to,
    subject: 'Hồ sơ giáo viên BandUp chưa được duyệt',
    text: ['Xin chào,', '', 'Hồ sơ giáo viên của bạn chưa được duyệt. Lý do:', rejectionReason, '', 'Bạn có thể sửa và nộp lại tại:', link, '', 'BandUp'].join('\n'),
    html: `<p>Xin chào,</p>
<p>Hồ sơ giáo viên của bạn chưa được duyệt. Lý do:</p>
<blockquote>${escapeHtml(rejectionReason)}</blockquote>
<p><a href="${link}">Sửa và nộp lại hồ sơ</a></p>
<p>BandUp</p>`,
  };
}
