import { z } from 'zod';
import { timestamp } from '../../../../docs/common.js';

export const uploadResponse = z
  .strictObject({
    uploadUrl: z.string().meta({ description: 'Presigned URL. PUT the file here within 5 minutes.' }),
    method: z.enum(['PUT']),
    headers: z.record(z.string(), z.string()).meta({ description: 'Send exactly these headers with the PUT (they are signed).' }),
    url: z.string().meta({ description: 'Public URL of the file: preview it, then send it when saving (audioUrl, imageUrl, coverImageUrl).' }),
    expiresAt: timestamp,
  })
  .meta({ id: 'UploadResponse' });

export const speakingUploadResponse = z
  .strictObject({
    files: z.array(
      z.strictObject({
        key: z.string().meta({ description: 'Send it back as audioKey when submitting. Not a public URL.' }),
        uploadUrl: z.string().meta({ description: 'Presigned URL. PUT the file here within 15 minutes.' }),
        method: z.enum(['PUT']),
        headers: z.record(z.string(), z.string()).meta({ description: 'Send exactly these headers with the PUT (they are signed).' }),
        expiresAt: timestamp,
      }),
    ).meta({ description: 'Same order as the request.' }),
  })
  .meta({ id: 'SpeakingUploadResponse' });
