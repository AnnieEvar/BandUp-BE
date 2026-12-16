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

export const speakingUploadBody = z
  .strictObject({
    files: z
      .array(
        z.strictObject({
          contentType: z.enum(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'])
            .meta({ description: 'What the browser recorded, without ";codecs=...". Send the same value as Content-Type in the PUT.' }),
          size: z.int().min(1).max(3 * 1024 * 1024).meta({ description: 'Bytes, at most 3 MB.' }),
        }),
      )
      .min(1)
      .max(30)
      .meta({ description: 'One file per answered question.' }),
  })
  .meta({ id: 'SpeakingUploadRequest' });
