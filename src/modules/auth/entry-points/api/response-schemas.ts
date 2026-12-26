import { z } from 'zod';
import { teacherStatus, verified } from '../../../user/entry-points/api/response-schemas.js';

export const authUser = z
  .strictObject({
    id: z.uuid(),
    email: z.string(),
    role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']),
    status: z.enum(['ACTIVE']),
    teacherStatus,
    verified,
  })
  .meta({ id: 'AuthUser' });
