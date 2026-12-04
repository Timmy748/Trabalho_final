import type { CookieSameSite } from '../config/env.js';

export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

export interface CookieOptions {
  readonly httpOnly?: boolean;
  readonly path?: string;
  readonly sameSite?: CookieSameSite;
  readonly secure?: boolean;
  readonly maxAgeSeconds?: number;
}

export interface AuthCookieTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
}

export interface AuthCookieConfig {
  readonly accessTokenMaxAgeSeconds: number;
  readonly refreshTokenMaxAgeSeconds: number;
  readonly secure: boolean;
  readonly sameSite: CookieSameSite;
  readonly path?: string;
}

export interface ClearAuthCookieConfig {
  readonly secure: boolean;
  readonly sameSite: CookieSameSite;
  readonly path?: string;
}

const VALID_COOKIE_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const decodeCookieValue = (rawValue: string): string => {
  const unquoted =
    rawValue.length >= 2 && rawValue.startsWith('"') && rawValue.endsWith('"')
      ? rawValue.slice(1, -1)
      : rawValue;

  try {
    return decodeURIComponent(unquoted);
  } catch {
    return unquoted;
  }
};

export const serializeCookie = (
  name: string,
  value: string,
  options: CookieOptions = {},
): string => {
  if (!VALID_COOKIE_NAME_REGEX.test(name)) {
    throw new Error(`Invalid cookie name: "${name}"`);
  }

  const path = options.path ?? '/';
  const httpOnly = options.httpOnly ?? true;
  const sameSite = options.sameSite ?? 'Lax';
  const secure = options.secure ?? false;

  const segments: readonly string[] = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    ...(httpOnly ? ['HttpOnly'] : []),
    `SameSite=${sameSite}`,
    ...(secure ? ['Secure'] : []),
    ...(options.maxAgeSeconds !== undefined
      ? [`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`]
      : []),
  ];

  return segments.join('; ');
};

export const serializeAuthCookies = (
  tokens: AuthCookieTokens,
  config: AuthCookieConfig,
): readonly string[] => {
  const path = config.path ?? '/';

  return Object.freeze([
    serializeCookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
      httpOnly: true,
      path,
      sameSite: config.sameSite,
      secure: config.secure,
      maxAgeSeconds: config.accessTokenMaxAgeSeconds,
    }),
    serializeCookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
      httpOnly: true,
      path,
      sameSite: config.sameSite,
      secure: config.secure,
      maxAgeSeconds: config.refreshTokenMaxAgeSeconds,
    }),
  ]);
};

export const serializeClearAuthCookies = (
  config: ClearAuthCookieConfig,
): readonly string[] => {
  const path = config.path ?? '/';

  return Object.freeze([
    serializeCookie(ACCESS_TOKEN_COOKIE, '', {
      httpOnly: true,
      path,
      sameSite: config.sameSite,
      secure: config.secure,
      maxAgeSeconds: 0,
    }),
    serializeCookie(REFRESH_TOKEN_COOKIE, '', {
      httpOnly: true,
      path,
      sameSite: config.sameSite,
      secure: config.secure,
      maxAgeSeconds: 0,
    }),
  ]);
};

export const parseCookies = (
  cookieHeader: string | undefined,
): Readonly<Record<string, string>> => {
  if (cookieHeader === undefined || cookieHeader.trim() === '') {
    return Object.freeze({});
  }

  const entries = cookieHeader
    .split(';')
    .map((segment): readonly [string, string] | null => {
      const trimmed = segment.trim();
      const separatorIndex = trimmed.indexOf('=');
      if (separatorIndex <= 0) {
        return null;
      }

      const name = trimmed.slice(0, separatorIndex).trim();
      if (name === '') {
        return null;
      }

      const rawValue = trimmed.slice(separatorIndex + 1).trim();
      return [name, decodeCookieValue(rawValue)];
    })
    .filter((entry): entry is readonly [string, string] => entry !== null);

  return Object.freeze(Object.fromEntries(entries));
};
