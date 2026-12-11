import { z } from 'zod';

export const uploadBody = z
  .strictObject({
    kind: z.enum(['AUDIO', 'IMAGE']),
    contentType: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .meta({ description: 'AUDIO: audio/mpeg, audio/mp4. IMAGE: image/jpeg, image/png, image/webp (no SVG).' }),
    size: z.int().min(1).meta({ description: 'Bytes. AUDIO ≤ 30 MB, IMAGE ≤ 5 MB.' }),
  })
  .meta({ id: 'UploadRequest' });
