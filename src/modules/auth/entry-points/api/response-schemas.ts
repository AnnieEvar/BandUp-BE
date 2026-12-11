import { z } from 'zod';

export const authUser = z
  .strictObject({
    id: z.uuid(),
    email: z.string(),
    role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']),
    status: z.enum(['ACTIVE']),
  })
  .meta({ id: 'AuthUser' });
