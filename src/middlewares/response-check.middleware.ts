import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';
import { apiError } from '../docs/common.js';
import { apiPaths } from '../docs/openapi.js';

type Documented = Record<string, Record<string, { responses?: Record<string, { content?: Record<string, { schema?: z.ZodType }> }> }>>;

// Express path "/api/v1/practice/tests/:testId" → OpenAPI path "/api/v1/practice/tests/{testId}".
function openapiPath(req: Request) {
  const routePath = (req.route as { path?: string } | undefined)?.path ?? '';
  const path = `${req.baseUrl}${routePath}`.replace(/:(\w+)/g, '{$1}');
  return path.length > 1 ? path.replace(/\/$/, '') : '/';
}

function findProblem(req: Request, status: number, body: unknown) {
  const sent: unknown = JSON.parse(JSON.stringify(body));

  if (status >= 400) {
    return apiError.safeParse(sent).success ? null : 'the error does not match ApiError';
  }

  const path = openapiPath(req);
  if (path !== '/' && !path.startsWith('/api/')) return null;

  const operation = (apiPaths as Documented)[path]?.[req.method.toLowerCase()];
  if (!operation) return 'this route is not documented';

  const schema = operation.responses?.[status]?.content?.['application/json']?.schema;
  if (!schema) return `status ${status} is not documented`;

  const result = schema.safeParse(sent);
  return result.success ? null : JSON.stringify(result.error.issues.slice(0, 5));
}

// Outside production, every JSON response must match its documented schema, so Swagger cannot drift from the code.
export const checkResponses: RequestHandler = (req, res, next) => {
  const send = res.json.bind(res);

  res.json = (body) => {
    const problem = req.route || res.statusCode >= 400 ? findProblem(req, res.statusCode, body) : null;
    if (problem) {
      throw new Error(`Response of ${req.method} ${req.originalUrl} (${res.statusCode}) does not match the docs: ${problem}`);
    }
    return send(body);
  };

  next();
};
