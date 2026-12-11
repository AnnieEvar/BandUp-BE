import type { ErrorRequestHandler, Response } from 'express';
import { Prisma } from '../generated/prisma/client.js';
import { AppError, type ErrorDetail } from '../shared/errors/app-error.js';

function sendError(res: Response, status: number, code: string, message: string, details: ErrorDetail[] = []) {
  res.status(status).json({ error: { code, message, details } });
}

// Nơi duy nhất đổi lỗi thành HTTP response.
// Express 5 tự chuyển lỗi của async handler tới đây, nên route không cần try/catch.
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof AppError) {
    sendError(res, error.status, error.code, error.message, error.details);
    return;
  }

  // express.json() báo body không phải JSON hoặc quá lớn.
  const bodyError = (error as { type?: string } | undefined)?.type;
  if (bodyError === 'entity.parse.failed') {
    sendError(res, 400, 'INVALID_JSON', 'Request body is not valid JSON');
    return;
  }
  if (bodyError === 'entity.too.large') {
    sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    return;
  }

  // Lưới an toàn cuối: service đã kiểm tra trước, nhưng DB vẫn có thể từ chối,
  // ví dụ bấm đúp nút "thêm câu" làm trùng thứ tự (UNIQUE).
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      sendError(res, 409, 'CONFLICT', 'The data changed while saving; reload and try again');
      return;
    }
    if (error.code === 'P2025') {
      sendError(res, 404, 'NOT_FOUND', 'Resource not found');
      return;
    }
  }

  console.error(error);
  sendError(res, 500, 'INTERNAL_ERROR', 'An internal server error occurred');
};
