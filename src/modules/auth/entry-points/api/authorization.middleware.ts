import type { RequestHandler } from 'express';
import { AppError } from '../../../../shared/errors/app-error.js';
import type { UserRole } from '../../../user/domain/dto/user-profile.dto.js';
import { findActiveUser } from '../../../user/domain/user.service.js';

export function requireRole(allowedRoles: UserRole[]): RequestHandler {
  return async (_req, res, next) => {
    const userId = res.locals.authUserId;

    if (!userId) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required');
    }

    const user = await findActiveUser(userId);
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Account is no longer available');
    }

    if (!allowedRoles.includes(user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }

    next();
  };
}

// Teacher features (grading) need a TEACHER account whose latest application was approved.
export const requireApprovedTeacher: RequestHandler = async (_req, res, next) => {
  const userId = res.locals.authUserId;
  if (!userId) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required');

  const user = await findActiveUser(userId);
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Account is no longer available');
  if (user.role !== 'TEACHER') throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  if (user.teacherStatus !== 'APPROVED') {
    throw new AppError(403, 'TEACHER_NOT_APPROVED', 'Your teacher application has not been approved yet');
  }

  next();
};
