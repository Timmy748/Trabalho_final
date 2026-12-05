import type { IncomingMessage } from 'node:http';
import {
  ACCESS_TOKEN_COOKIE,
  parseCookies,
  type TokenAdapter,
} from '../../adapters/token.ts';
import type { Middleware } from '../../core/router/router.ts';
import { forbiddenError, unauthorizedError } from '../../shared/errors.ts';
import type { AuthState, AuthUser } from './dtos.ts';

export interface AuthMiddlewares {
  readonly optionalAuth: Middleware;
  readonly requireAuth: Middleware;
  readonly requireAdmin: Middleware;
}

const CORS_ALLOWED_METHODS = 'GET, POST, PATCH, PUT, DELETE, OPTIONS, HEAD';
const CORS_ALLOWED_HEADERS = 'Content-Type, Authorization';

const parseAllowedOrigins = (corsOrigin: string): readonly string[] =>
  Object.freeze(
    corsOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0 && origin !== '*'),
  );

const resolveAllowOrigin = (
  requestOriginHeader: string | undefined,
  allowedOrigins: readonly string[],
): string | null => {
  if (allowedOrigins.length === 0) {
    return null;
  }
  if (requestOriginHeader !== undefined && allowedOrigins.includes(requestOriginHeader)) {
    return requestOriginHeader;
  }
  return allowedOrigins[0] ?? null;
};

const buildCorsHeaders = (
  allowOrigin: string | null,
): Readonly<Record<string, string>> =>
  Object.freeze({
    ...(allowOrigin !== null ? { 'Access-Control-Allow-Origin': allowOrigin } : {}),
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': CORS_ALLOWED_METHODS,
    'Access-Control-Allow-Headers': CORS_ALLOWED_HEADERS,
    Vary: 'Origin',
  });

/**
 * Creates a global CORS middleware supporting credentialed requests (HttpOnly cookies)
 * and OPTIONS preflight responses with explicit allowed origins.
 */
export const createCorsMiddleware = (corsOrigin: string): Middleware => {
  const allowedOrigins = parseAllowedOrigins(corsOrigin);

  return (ctx, next) => {
    const requestOrigin = ctx.request.headers.origin;
    const allowOrigin = resolveAllowOrigin(requestOrigin, allowedOrigins);
    const corsHeaders = buildCorsHeaders(allowOrigin);

    const method = (ctx.request.method ?? 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      return {
        status: 204,
        headers: corsHeaders,
      };
    }

    if (!ctx.response.headersSent) {
      Object.entries(corsHeaders).forEach(([key, value]: readonly [string, string]): void => {
        ctx.response.setHeader(key, value);
      });
    }

    return next();
  };
};

interface ExtractedAccessToken {
  readonly token: string | null;
  readonly malformedBearer: boolean;
}

const extractAccessToken = (req: IncomingMessage): ExtractedAccessToken => {
  const rawAuthHeader = req.headers.authorization;
  if (typeof rawAuthHeader === 'string' && rawAuthHeader.trim() !== '') {
    const trimmed = rawAuthHeader.trim();
    const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
    const bearerToken = match?.[1];
    if (bearerToken === undefined || bearerToken === '') {
      return { token: null, malformedBearer: true };
    }
    return { token: bearerToken, malformedBearer: false };
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[ACCESS_TOKEN_COOKIE];
  if (cookieToken !== undefined && cookieToken.trim() !== '') {
    return { token: cookieToken.trim(), malformedBearer: false };
  }

  return { token: null, malformedBearer: false };
};

const toAuthUser = (payload: {
  readonly sub: number;
  readonly role: string;
  readonly email: string;
}): AuthUser =>
  Object.freeze({
    userId: payload.sub,
    role: payload.role,
    email: payload.email,
  });

/**
 * Creates authentication and authorization middlewares backed by `TokenAdapter`.
 */
export const createAuthMiddlewares = (tokenAdapter: TokenAdapter): AuthMiddlewares => {
  const optionalAuth: Middleware = async (ctx, next) => {
    const { token, malformedBearer } = extractAccessToken(ctx.request);
    if (malformedBearer || token === null) {
      return next();
    }

    const verification = await tokenAdapter.verifyAccessToken(token);
    if (!verification.ok) {
      return next();
    }

    return next({
      auth: toAuthUser(verification.value),
    });
  };

  const requireAuth: Middleware = async (ctx, next) => {
    const { token, malformedBearer } = extractAccessToken(ctx.request);
    if (malformedBearer || token === null) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Authentication required');
    }

    const verification = await tokenAdapter.verifyAccessToken(token);
    if (!verification.ok) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw verification.error;
    }

    return next({
      auth: toAuthUser(verification.value),
    });
  };

  const requireAdmin: Middleware = (ctx, next) => {
    const auth = (ctx.state as Partial<AuthState>).auth;
    if (auth === undefined) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Authentication required');
    }

    if (auth.role !== 'admin') {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw forbiddenError('Admin access required');
    }

    return next();
  };

  return Object.freeze({
    optionalAuth,
    requireAuth,
    requireAdmin,
  });
};
