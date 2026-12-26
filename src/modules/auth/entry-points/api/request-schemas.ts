import { z } from 'zod';

const password = z.string().max(128).meta({ format: 'password', writeOnly: true });

export const registerBody = z
  .object({
    email: z
      .string()
      .trim()
      .max(255)
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Must be a valid email')
      .meta({ description: 'Trimmed and lowercased before storage.', example: 'student@example.com' }),
    password: password.min(8),
  })
  .meta({ id: 'RegisterRequest', description: 'Other fields (such as role) are ignored.' });

export const registerTeacherBody = registerBody
  .extend({
    displayName: z.string().trim().min(1).max(100).meta({ description: 'Shown next to forum posts and gradings.', example: 'Cô Lan IELTS' }),
  })
  .meta({ id: 'RegisterTeacherRequest', description: 'Other fields (such as role) are ignored.' });

export const loginBody = z
  .object({
    email: z.string().max(255).meta({ description: 'Trimmed and lowercased for lookup.', example: 'student@example.com' }),
    password: password.min(1),
  })
  .meta({ id: 'LoginRequest' });

export const changePasswordBody = z
  .strictObject({
    currentPassword: password.min(1),
    newPassword: password.min(8).meta({ description: 'Same rules as registration: 8–128 characters.' }),
  })
  .meta({ id: 'ChangePasswordRequest' });

export const passwordResetBody = z
  .strictObject({
    email: z.string().trim().max(255).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Must be a valid email').meta({ example: 'student@example.com' }),
  })
  .meta({ id: 'PasswordResetRequest' });

export const passwordResetConfirmBody = z
  .strictObject({
    token: z.string().min(1).max(200).meta({ description: 'The token query parameter of the link in the email.' }),
    newPassword: password.min(8).meta({ description: 'Same rules as registration: 8–128 characters.' }),
  })
  .meta({ id: 'PasswordResetConfirmRequest' });
