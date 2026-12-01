import type { RequestHandler } from 'express';
import type { UserRole } from '../../../user/domain/dto/user-profile.dto.js';
import { getMyProfile } from '../../../user/domain/user.service.js';

export function requireRole(allowedRoles: UserRole[]): RequestHandler {
  return async (_req, res, next) => {
    const userId = res.locals.authUserId;

    if (!userId) {
      res.status(401).json({
        message: 'Authentication is required',
      });
      return;
    }

    const user = await getMyProfile(userId);
    if (!user) {
      res.status(401).json({
        message: 'Account is no longer available',
      });
      return;
    }

    if (!allowedRoles.includes(user.role)) {
      res.status(403).json({
        message: 'You do not have permission to perform this action',
      });
      return;
    }

    next();
  };
}
