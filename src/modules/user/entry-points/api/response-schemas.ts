import { z } from 'zod';
import { pageOf, timestamp } from '../../../../docs/common.js';

export const teacherStatus = z
  .enum(['NONE', 'PENDING', 'APPROVED', 'REJECTED'])
  .nullable()
  .meta({ description: 'Status of the latest teacher application; NONE before the first one. null for non-teacher accounts.' });

export const verified = z.boolean().meta({ description: 'Verified teacher badge: an admin approved one of their applications.' });

export const userProfile = z
  .strictObject({
    id: z.uuid(),
    email: z.string(),
    displayName: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']),
    status: z.enum(['ACTIVE']),
    teacherStatus,
    verified,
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
    teacherStatus,
    verified,
    createdAt: timestamp,
  })
  .meta({ id: 'AdminUser' });

const targetBand = z.number().nullable();

export const learningTargets = z
  .strictObject({
    bands: z.strictObject({ overall: targetBand, listening: targetBand, reading: targetBand, writing: targetBand, speaking: targetBand }),
    examDate: z.iso.date().nullable(),
    updatedAt: timestamp.nullable().meta({ description: 'null until the first save.' }),
  })
  .meta({ id: 'LearningTargets' });

export const adminUserPage = pageOf(adminUser, 'AdminUserPage');
