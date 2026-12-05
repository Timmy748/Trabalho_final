import type { ServerResponse } from 'node:http';
import { isAppError, type AppError } from '../../shared/errors.ts';
import type { HttpResponseResult, RouteHandlerResult } from './types.ts';

const appendCookies = (res: ServerResponse, cookies: readonly string[]): void => {
  if (cookies.length === 0) {
    return;
  }
  const existing = res.getHeader('Set-Cookie');
  const existingList: readonly string[] =
    existing === undefined
      ? []
      : Array.isArray(existing)
        ? existing.map(String)
        : [String(existing)];
  res.setHeader('Set-Cookie', [...existingList, ...cookies]);
};

const writeBody = (res: ServerResponse, body: unknown): void => {
  if (body === undefined) {
    res.end();
    return;
  }

  if (Buffer.isBuffer(body)) {
    if (!res.hasHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/octet-stream');
    }
    res.end(body);
    return;
  }

  const contentType = res.getHeader('Content-Type');
  const contentTypeStr = typeof contentType === 'string' ? contentType.toLowerCase() : '';
  if (typeof body === 'string' && contentTypeStr !== '' && !contentTypeStr.includes('json')) {
    res.end(body);
    return;
  }

  if (!res.hasHeader('Content-Type')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
  }
  res.end(JSON.stringify(body));
};

/**
 * Serializes an HttpResponseResult (or void -> 204) onto a Node ServerResponse
 * if the handler has not already ended the response stream.
 */
export const sendHttpResult = (res: ServerResponse, result: RouteHandlerResult): void => {
  if (res.writableEnded) {
    return;
  }

  if (result === undefined) {
    if (!res.headersSent) {
      res.statusCode = 204;
    }
    res.end();
    return;
  }

  const httpResult: HttpResponseResult = result;
  if (!res.headersSent) {
    res.statusCode = httpResult.status;

    if (httpResult.headers !== undefined) {
      Object.entries(httpResult.headers).forEach(([key, value]: readonly [string, string]): void => {
        res.setHeader(key, value);
      });
    }

    if (httpResult.cookies !== undefined) {
      appendCookies(res, httpResult.cookies);
    }
  }

  writeBody(res, httpResult.body);
};

interface SerializedErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: AppError['details'];
    readonly stack?: string;
  };
}

const formatAppErrorPayload = (error: AppError): SerializedErrorBody => ({
  error: {
    code: error.code,
    message: error.message,
    ...(error.details !== undefined ? { details: error.details } : {}),
  },
});

const formatUnknownErrorPayload = (error: unknown, isProduction: boolean): SerializedErrorBody => {
  if (isProduction) {
    return {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    };
  }

  if (error instanceof Error) {
    return {
      error: {
        code: 'INTERNAL_ERROR',
        message: error.message,
        ...(error.stack !== undefined ? { stack: error.stack } : {}),
      },
    };
  }

  return {
    error: {
      code: 'INTERNAL_ERROR',
      message: String(error),
    },
  };
};

/**
 * Centralized HTTP error serializer mapping AppError and unexpected errors to JSON responses.
 */
export const sendErrorResponse = (
  res: ServerResponse,
  error: unknown,
  isProduction: boolean,
): void => {
  if (res.writableEnded) {
    return;
  }

  if (res.headersSent) {
    res.end();
    return;
  }

  if (isAppError(error)) {
    res.statusCode = error.statusCode;
    if (error.allowHeader !== undefined) {
      res.setHeader('Allow', error.allowHeader);
    }
    if (error.statusCode === 413) {
      res.setHeader('Connection', 'close');
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(formatAppErrorPayload(error)));
    return;
  }

  res.statusCode = 500;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(formatUnknownErrorPayload(error, isProduction)));
};
