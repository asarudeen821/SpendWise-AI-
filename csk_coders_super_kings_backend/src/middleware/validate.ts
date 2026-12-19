import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { validation } from '../lib/errors';

type Schemas = { body?: ZodType; query?: ZodType; params?: ZodType };

/** zod-validates body/query/params; parsed values land in req.valid (strict schemas reject unknown keys). */
export const validate =
  (schemas: Schemas): RequestHandler =>
  (req, _res, next) => {
    const fields: Record<string, string> = {};
    req.valid = {};
    for (const part of ['body', 'query', 'params'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        req.valid[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          const key = issue.path.join('.') || part;
          fields[key] ??= issue.message;
        }
      }
    }
    if (Object.keys(fields).length) throw validation(fields);
    next();
  };
