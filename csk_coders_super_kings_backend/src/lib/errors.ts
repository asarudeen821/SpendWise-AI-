export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const unauthorized = (message = 'Not signed in') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have access to this', code = 'FORBIDDEN') =>
  new AppError(403, code, message);
export const notFound = (message = 'Not found') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);
/** Business-rule violation (valid request, but not allowed by the domain rules). */
export const unprocessable = (message: string, code = 'BUSINESS_RULE') => new AppError(422, code, message);
export const validation = (fields: Record<string, string>, message = 'Validation failed') =>
  new AppError(400, 'VALIDATION_ERROR', message, fields);
