import { z } from 'zod';
import { pageOf, timestamp } from '../../../../docs/common.js';
import { evidenceKind } from './request-schemas.js';

const applicationStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED']);

const evidenceFile = z.strictObject({
  key: z.string().meta({ description: 'Send it back in TE-03 to keep this file when resubmitting.' }),
  name: z.string(),
  kind: evidenceKind,
  contentType: z.string().meta({ description: 'Read from storage, not from the client.' }),
  size: z.int().meta({ description: 'Bytes, read from storage.' }),
});

const historyItem = z.strictObject({
  id: z.uuid(),
  status: applicationStatus,
  decisionReason: z.string().nullable(),
  createdAt: timestamp,
  decidedAt: timestamp.nullable(),
});

const applicationFields = {
  id: z.uuid(),
  status: applicationStatus,
  certificateName: z.string(),
  introduction: z.string(),
  decisionReason: z.string().nullable().meta({ description: 'Set when REJECTED.' }),
  createdAt: timestamp,
  decidedAt: timestamp.nullable(),
  history: z.array(historyItem).meta({ description: 'Earlier applications of the same user, newest first.' }),
};

export const evidenceUploadResponse = z
  .strictObject({
    files: z.array(
      z.strictObject({
        key: z.string().meta({ description: 'Send it back in TE-03. Not a public URL.' }),
        uploadUrl: z.string().meta({ description: 'Presigned URL. PUT the file here within 15 minutes.' }),
        method: z.enum(['PUT']),
        headers: z.record(z.string(), z.string()).meta({ description: 'Send exactly these headers with the PUT (they are signed).' }),
        expiresAt: timestamp,
      }),
    ).meta({ description: 'Same order as the request.' }),
  })
  .meta({ id: 'EvidenceUploadResponse' });

export const myApplication = z
  .strictObject({ ...applicationFields, files: z.array(evidenceFile) })
  .meta({ id: 'MyTeacherApplication' });

export const adminApplication = z
  .strictObject({
    ...applicationFields,
    files: z.array(evidenceFile.extend({ downloadUrl: z.string().meta({ description: 'Valid for 15 minutes; read the application again for a new one.' }) })),
    applicant: z.strictObject({
      id: z.uuid(),
      displayName: z.string().nullable(),
      email: z.string(),
      status: z.enum(['ACTIVE', 'DEACTIVATED']),
      createdAt: timestamp,
    }),
  })
  .meta({ id: 'AdminTeacherApplication' });

export const adminApplicationPage = pageOf(
  z.strictObject({
    id: z.uuid(),
    status: applicationStatus,
    certificateName: z.string(),
    applicant: z.strictObject({ id: z.uuid(), displayName: z.string().nullable(), email: z.string() }),
    fileCount: z.int(),
    submissionCount: z.int().meta({ description: 'How many applications this user has sent, this one included.' }),
    createdAt: timestamp,
    decidedAt: timestamp.nullable(),
  }),
  'AdminTeacherApplicationPage',
);
