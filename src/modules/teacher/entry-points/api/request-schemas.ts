import { z } from 'zod';

export const evidenceKind = z
  .enum(['LANGUAGE_CERTIFICATE', 'TEACHING_CERTIFICATE', 'DEGREE', 'EXPERIENCE', 'OTHER'])
  .meta({ id: 'EvidenceKind' });

export const evidenceUploadBody = z
  .strictObject({
    files: z
      .array(
        z.strictObject({
          contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']).meta({ description: 'Send the same value as Content-Type in the PUT.' }),
          size: z.int().min(1).max(5 * 1024 * 1024).meta({ description: 'Bytes, at most 5 MB.' }),
        }),
      )
      .min(1)
      .max(3)
      .meta({ description: 'Only the new files; files kept from an earlier application need no upload.' }),
  })
  .meta({ id: 'EvidenceUploadRequest' });

export const applicationBody = z
  .strictObject({
    certificateName: z.string().trim().min(1).max(120).meta({ description: 'Full name as printed on the certificates. Only the applicant and admins see it.' }),
    introduction: z.string().trim().min(1).max(2000).meta({ description: 'Qualifications, experience, and what each file shows.' }),
    files: z
      .array(
        z.strictObject({
          key: z.string().min(1).max(300).meta({ description: 'A key from TE-02, or the key of a file in one of your earlier applications.' }),
          name: z.string().trim().min(1).max(255).meta({ description: 'Original file name, shown to the admin.' }),
          kind: evidenceKind.optional().meta({ description: 'Defaults to OTHER.' }),
        }),
      )
      .min(1)
      .max(3),
  })
  .meta({ id: 'TeacherApplicationRequest' });

export const listApplicationsQuery = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional().meta({ description: 'PENDING lists the oldest first; anything else the newest first.' }),
  q: z.string().trim().min(1).max(100).optional().meta({ description: 'Case-insensitive search in display name, email and name on certificates.' }),
});

export const applicationIdParams = z.object({ applicationId: z.uuid().meta({ description: 'Teacher application UUID.' }) });

export const decisionBody = z
  .discriminatedUnion('decision', [
    z.strictObject({ decision: z.literal('APPROVED') }),
    z.strictObject({
      decision: z.literal('REJECTED'),
      reason: z.string().trim().min(1).max(1000).meta({ description: 'Sent to the applicant by email.' }),
    }),
  ])
  .meta({ id: 'TeacherApplicationDecisionRequest' });
