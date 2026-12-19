import { z } from 'zod';
import { pageOf, timestamp } from '../../../../docs/common.js';

export const userProfile = z
  .strictObject({
    id: z.uuid(),
    email: z.string(),
    displayName: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']),
    status: z.enum(['ACTIVE']),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .meta({ id: 'UserProfile' });

export const adminUser = z
  .strictObject({
    id: z.uuid(),
    email: z.string(),
    displayName: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']),
    status: z.enum(['ACTIVE', 'DEACTIVATED']),
    createdAt: timestamp,
  })
  .meta({ id: 'AdminUser' });

export const adminUserPage = pageOf(adminUser, 'AdminUserPage');
