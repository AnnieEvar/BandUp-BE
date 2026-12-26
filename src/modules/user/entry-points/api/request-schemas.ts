import { z } from 'zod';

const notEmpty = (body: object) => Object.keys(body).length > 0;

export const editProfileBody = z
  .strictObject({
    displayName: z.string().trim().min(1).max(100).optional().meta({ description: 'Shown as the author of forum posts and comments.' }),
    avatarUrl: z
      .url({ protocol: /^https$/ })
      .max(2048)
      .nullable()
      .optional()
      .meta({ description: 'The url returned by POST /users/me/avatar-upload, or null to remove the avatar.' }),
  })
  .refine(notEmpty, 'Send at least one field')
  .meta({ id: 'EditProfileRequest', description: 'Send at least one field.' });

export const avatarUploadBody = z
  .strictObject({
    contentType: z.string().trim().min(1).max(100).meta({ description: 'image/jpeg, image/png or image/webp.' }),
    size: z.int().min(1).meta({ description: 'Bytes, at most 2 MB.' }),
  })
  .meta({ id: 'AvatarUploadRequest' });

const targetBand = z.number().min(0).max(9).multipleOf(0.5).nullable().optional().meta({ description: '0–9 in steps of 0.5; null or missing = not set.' });

export const learningTargetsBody = z
  .strictObject({
    bands: z.strictObject({ overall: targetBand, listening: targetBand, reading: targetBand, writing: targetBand, speaking: targetBand }),
    examDate: z.iso.date().nullable().optional().meta({ description: 'YYYY-MM-DD, today or later (Vietnam time); null or missing = not set.' }),
  })
  .meta({ id: 'LearningTargetsRequest', description: 'Replaces every target: a field sent as null or left out is cleared.' });

export const userIdParams = z.object({ userId: z.uuid().meta({ description: 'User UUID.' }) });

export const listUsersQuery = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().min(1).max(100).optional().meta({ description: 'Case-insensitive search in email and display name.' }),
  role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']).optional(),
  status: z.enum(['ACTIVE', 'DEACTIVATED']).optional(),
});

export const userStatusBody = z
  .strictObject({ status: z.enum(['ACTIVE', 'DEACTIVATED']) })
  .meta({ id: 'ChangeUserStatusRequest' });
