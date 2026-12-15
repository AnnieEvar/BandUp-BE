import { z } from 'zod';
import type { ZodOpenApiResponseObject } from 'zod-openapi';

export const timestamp = z.iso.datetime();

export const apiError = z
  .strictObject({
    error: z.strictObject({
      code: z.string().meta({ example: 'VALIDATION_FAILED' }),
      message: z.string(),
      details: z.array(
        z.strictObject({
          path: z.string().meta({ description: 'Dot path of the field, e.g. groups.0.questions.2.answerData.key.' }),
          code: z.string().optional().meta({ description: 'Sub-code, e.g. a publish issue code.' }),
          message: z.string(),
        }),
      ),
    }),
  })
  .meta({ id: 'ApiError', description: 'Error format used by every endpoint.' });

export const message = z.strictObject({ message: z.string() }).meta({ id: 'Message' });

export function pageOf<Item extends z.ZodType>(item: Item, id: string) {
  return z
    .strictObject({
      items: z.array(item),
      page: z.int().min(1),
      pageSize: z.int().min(1).max(100),
      total: z.int().min(0),
    })
    .meta({ id });
}

export function ok(schema: z.ZodType, description = 'Success.', example?: unknown): ZodOpenApiResponseObject {
  return { description, content: { 'application/json': { schema, ...(example === undefined ? {} : { example }) } } };
}

export function fail(description: string, example?: unknown): ZodOpenApiResponseObject {
  return { description, content: { 'application/json': { schema: apiError, ...(example === undefined ? {} : { example }) } } };
}

export function errorExample(code: string, message: string, details: object[] = []) {
  return { error: { code, message, details } };
}

export const errors = {
  validation: fail(
    'Body, query or path parameter is invalid (VALIDATION_FAILED, INVALID_JSON); details[].path points at the field.',
    errorExample('VALIDATION_FAILED', 'Request is invalid', [{ path: 'title', message: 'Required' }]),
  ),
  unauthenticated: fail('Missing, invalid or expired access cookie, or the account is unavailable (UNAUTHENTICATED).'),
  notAdmin: fail('Not an ADMIN (FORBIDDEN), or the Origin is not trusted for a write (ORIGIN_NOT_ALLOWED).'),
  origin: fail(
    'The Origin header is missing or not trusted for a write (ORIGIN_NOT_ALLOWED).',
    errorExample('ORIGIN_NOT_ALLOWED', 'Request origin is not allowed'),
  ),
  rateLimited: fail(
    'Too many requests (RATE_LIMITED): auth limits per IP, forum writes per account.',
    errorExample('RATE_LIMITED', 'Too many requests from this IP, please try again after 15 minutes'),
  ),
  internal: fail('Unexpected server or database error (INTERNAL_ERROR).', errorExample('INTERNAL_ERROR', 'An internal server error occurred')),
};

export const accessCookie = [{ AccessCookie: [] }];
export const publicAccess = [];

export function anyJson(description = 'Any JSON value.') {
  return z.unknown().meta({ description });
}
