import * as argon2 from 'argon2';
import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { mailer, type MailMessage } from '../../../shared/mail/mailer.js';
import { findActiveUser } from '../../user/domain/user.service.js';
import {
  deleteResetToken,
  findLatestResetToken,
  findUserByEmail,
  replaceResetToken,
  updatePasswordHash,
  useResetToken,
} from '../data-access/auth.repository.js';
import { revokeUserSessions } from '../data-access/session.repository.js';
import { createRandomToken, hashToken } from './token.service.js';

export async function hashPassword(password: string): Promise<string> {
  const passwordHash = await argon2.hash(password);

  return passwordHash;
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  const matches = await argon2.verify(passwordHash, password);

  return matches;
}

const linkLifetimeMinutes = 30;
const resendWaitMinutes = 5;
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);

export async function requestPasswordReset(email: string) {
  const user = await findUserByEmail(email.trim().toLowerCase());
  if (!user || user.deletedAt !== null || user.status !== 'ACTIVE') return;

  void sendResetLink(user).catch((error: unknown) => {
    console.error('Password reset email failed', error);
  });
}

export async function confirmPasswordReset(token: string, newPassword: string) {
  const userId = await useResetToken(hashToken(token));
  if (!userId || !await findActiveUser(userId)) {
    throw new AppError(400, 'RESET_TOKEN_INVALID', 'This reset link is invalid or has expired', [
      { path: 'token', message: 'Invalid or expired' },
    ]);
  }

  await updatePasswordHash(userId, await hashPassword(newPassword));
  await revokeUserSessions(userId);
}

async function sendResetLink(user: { id: string; email: string }) {
  const latest = await findLatestResetToken(user.id);
  const sentRecently = latest !== null && latest.createdAt > minutesFromNow(-resendWaitMinutes);
  if (sentRecently) return;

  const token = createRandomToken();
  const tokenId = await replaceResetToken(user.id, hashToken(token), minutesFromNow(linkLifetimeMinutes));

  try {
    await mailer.send(resetEmail(user.email, `${env.mail.appUrl}/reset-password?token=${token}`));
  } catch (error) {
    await deleteResetToken(tokenId);
    throw error;
  }
}

function resetEmail(to: string, link: string): MailMessage {
  const text = [
    'Xin chào,',
    '',
    'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản BandUp của bạn.',
    `Mở đường dẫn sau để đặt mật khẩu mới (hết hạn sau ${linkLifetimeMinutes} phút, chỉ dùng được một lần):`,
    link,
    '',
    'Nếu bạn không yêu cầu, hãy bỏ qua thư này; mật khẩu của bạn không thay đổi.',
    '',
    'BandUp',
  ].join('\n');

  const html = `<p>Xin chào,</p>
<p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản BandUp của bạn.</p>
<p><a href="${link}">Đặt mật khẩu mới</a></p>
<p>Đường dẫn hết hạn sau ${linkLifetimeMinutes} phút và chỉ dùng được một lần. Nếu nút không mở được, hãy dán đường dẫn này vào trình duyệt:<br>${link}</p>
<p>Nếu bạn không yêu cầu, hãy bỏ qua thư này; mật khẩu của bạn không thay đổi.</p>
<p>BandUp</p>`;

  return { to, subject: 'Đặt lại mật khẩu BandUp', text, html };
}
