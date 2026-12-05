import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, errors as joseErrors, jwtVerify, type JWTPayload } from 'jose';
import { type AppError, unauthorizedError } from '../shared/errors.ts';
import { type Result, err, ok } from '../shared/result.ts';

export {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  parseCookies,
  serializeAuthCookies,
  serializeClearAuthCookies,
  serializeCookie,
  type AuthCookieConfig,
  type AuthCookieTokens,
  type ClearAuthCookieConfig,
  type CookieOptions,
} from './cookies.ts';

export interface AccessTokenPayload {
  readonly sub: number;
  readonly role: string;
  readonly email: string;
  readonly iat?: number;
  readonly exp?: number;
}

export interface GeneratedRefreshToken {
  readonly rawToken: string;
  readonly tokenHash: string;
}

export interface TokenAdapterConfig {
  readonly jwtSecret: string;
  readonly accessTokenTtlSeconds: number;
}

export interface TokenAdapter {
  readonly signAccessToken: (payload: AccessTokenPayload) => Promise<string>;
  readonly verifyAccessToken: (token: string) => Promise<Result<AccessTokenPayload, AppError>>;
  readonly generateRefreshToken: () => GeneratedRefreshToken;
  readonly hashRefreshToken: (rawToken: string) => string;
}

const REFRESH_TOKEN_BYTE_LENGTH = 32;

const parseSubjectId = (rawSub: unknown): number | null => {
  if (typeof rawSub === 'number') {
    return Number.isSafeInteger(rawSub) && rawSub >= 0 ? rawSub : null;
  }

  if (typeof rawSub === 'string') {
    const trimmed = rawSub.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }

  return null;
};

const extractAccessTokenPayload = (jwtPayload: JWTPayload): AccessTokenPayload | null => {
  const sub = parseSubjectId(jwtPayload.sub);
  const role = jwtPayload.role;
  const email = jwtPayload.email;
  const exp = jwtPayload.exp;
  const iat = jwtPayload.iat;

  if (
    sub === null ||
    typeof role !== 'string' ||
    role.trim() === '' ||
    typeof email !== 'string' ||
    email.trim() === '' ||
    typeof exp !== 'number' ||
    !Number.isFinite(exp)
  ) {
    return null;
  }

  return Object.freeze({
    sub,
    role,
    email,
    ...(typeof iat === 'number' && Number.isFinite(iat) ? { iat } : {}),
    exp,
  });
};

export const hashRefreshToken = (rawToken: string): string =>
  createHash('sha256').update(rawToken, 'utf8').digest('hex');

export const generateRefreshToken = (): GeneratedRefreshToken => {
  const rawToken = randomBytes(REFRESH_TOKEN_BYTE_LENGTH).toString('base64url');
  const tokenHash = hashRefreshToken(rawToken);
  return Object.freeze({ rawToken, tokenHash });
};

export const createTokenAdapter = (config: TokenAdapterConfig): TokenAdapter => {
  if (config.jwtSecret.length === 0) {
    throw new Error('jwtSecret must be a non-empty string');
  }
  if (!Number.isInteger(config.accessTokenTtlSeconds) || config.accessTokenTtlSeconds <= 0) {
    throw new Error('accessTokenTtlSeconds must be a positive integer');
  }

  const secretKey = new TextEncoder().encode(config.jwtSecret);

  const signAccessToken = async (payload: AccessTokenPayload): Promise<string> => {
    if (!Number.isSafeInteger(payload.sub) || payload.sub < 0) {
      throw new Error('AccessTokenPayload.sub must be a non-negative safe integer');
    }

    const iat = payload.iat ?? Math.floor(Date.now() / 1000);
    const exp = payload.exp ?? iat + config.accessTokenTtlSeconds;

    return new SignJWT({
      role: payload.role,
      email: payload.email,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(String(payload.sub))
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .sign(secretKey);
  };

  const verifyAccessToken = async (
    token: string,
  ): Promise<Result<AccessTokenPayload, AppError>> => {
    if (token.trim() === '') {
      return err(unauthorizedError('Invalid access token'));
    }

    try {
      const { payload } = await jwtVerify(token, secretKey, {
        algorithms: ['HS256'],
        requiredClaims: ['sub', 'exp'],
      });

      const parsed = extractAccessTokenPayload(payload);
      if (parsed === null) {
        return err(unauthorizedError('Invalid access token payload'));
      }

      return ok(parsed);
    } catch (error: unknown) {
      if (error instanceof joseErrors.JWTExpired) {
        return err(unauthorizedError('Access token expired'));
      }
      return err(unauthorizedError('Invalid access token'));
    }
  };

  return Object.freeze({
    signAccessToken,
    verifyAccessToken,
    generateRefreshToken,
    hashRefreshToken,
  });
};
