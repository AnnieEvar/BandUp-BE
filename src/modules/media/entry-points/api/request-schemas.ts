import { z } from 'zod';

export const uploadBody = z.strictObject({
  kind: z.enum(['AUDIO', 'IMAGE']),
  contentType: z.string().trim().min(1).max(100),
  size: z.int().min(1),
});
