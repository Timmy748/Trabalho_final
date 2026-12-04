export type AppErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'INTERNAL_ERROR';

export interface FieldErrorDetail {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface AppError {
  readonly kind: 'AppError';
  readonly code: AppErrorCode;
  readonly statusCode: number;
  readonly message: string;
  readonly details?: readonly FieldErrorDetail[];
  readonly allowHeader?: string;
}

export const isAppError = (value: unknown): value is AppError =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  (value as { readonly kind?: unknown }).kind === 'AppError';

export const createAppError = (
  code: AppErrorCode,
  statusCode: number,
  message: string,
  extra?: {
    readonly details?: readonly FieldErrorDetail[];
    readonly allowHeader?: string;
  },
): AppError => {
  const base: AppError = {
    kind: 'AppError',
    code,
    statusCode,
    message,
    ...(extra?.details !== undefined ? { details: extra.details } : {}),
    ...(extra?.allowHeader !== undefined ? { allowHeader: extra.allowHeader } : {}),
  };
  return Object.freeze(base);
};

export const badRequestError = (message: string): AppError =>
  createAppError('BAD_REQUEST', 400, message);

export const validationError = (
  message: string,
  details: readonly FieldErrorDetail[],
): AppError => createAppError('VALIDATION_ERROR', 400, message, { details });

export const unauthorizedError = (message = 'Authentication required'): AppError =>
  createAppError('UNAUTHORIZED', 401, message);

export const forbiddenError = (message = 'Insufficient permissions'): AppError =>
  createAppError('FORBIDDEN', 403, message);

export const notFoundError = (message = 'Resource not found'): AppError =>
  createAppError('NOT_FOUND', 404, message);

export const methodNotAllowedError = (allowHeader: string): AppError =>
  createAppError('METHOD_NOT_ALLOWED', 405, 'Method not allowed', { allowHeader });

export const conflictError = (message: string): AppError =>
  createAppError('CONFLICT', 409, message);

export const payloadTooLargeError = (message = 'Payload too large'): AppError =>
  createAppError('PAYLOAD_TOO_LARGE', 413, message);

export const internalError = (message = 'Internal server error'): AppError =>
  createAppError('INTERNAL_ERROR', 500, message);
