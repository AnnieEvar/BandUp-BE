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

export const loginBody = z
  .object({
    email: z.string().max(255).meta({ description: 'Trimmed and lowercased for lookup.', example: 'student@example.com' }),
    password: password.min(1),
  })
  .meta({ id: 'LoginRequest' });
