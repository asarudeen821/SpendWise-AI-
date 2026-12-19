import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, notFound } from '../lib/errors';
import { logger } from '../lib/logger';

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(notFound('Route not found'));

/** Every error leaves as { error: { code, message, fields? } }. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let status = 500;
  let body: { code: string; message: string; fields?: Record<string, string> } = {
    code: 'INTERNAL',
    message: 'Internal error',
  };

  if (err instanceof AppError) {
    status = err.status;
    body = { code: err.code, message: err.message, ...(err.fields ? { fields: err.fields } : {}) };
  } else if (err?.code === 11000 || err?.name === 'MongoServerError' && err?.code === 11000) {
    status = 409;
    body = { code: 'CONFLICT', message: 'A record with the same unique value already exists' };
  } else if (err?.name === 'ValidationError') {
    status = 400;
    body = { code: 'VALIDATION_ERROR', message: err.message || 'Validation failed' };
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    body = { code: 'VALIDATION_ERROR', message: 'Malformed JSON body' };
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    body = { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' };
  }

  if (status >= 500) logger.error({ err: err?.message, stack: err?.stack, requestId: req.requestId }, 'unhandled error');
  if (res.headersSent) return;
  res.status(status).json({ error: body });
};
