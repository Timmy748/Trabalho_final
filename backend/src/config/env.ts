export type CookieSameSite = 'Lax' | 'Strict' | 'None';

export interface EnvConfig {
  readonly nodeEnv: string;
  readonly host: string;
  readonly port: number;
  readonly dbPath: string;
  readonly storagePath: string;
  readonly maxVideoUploadBytes: number;
  readonly passwordPepper: string;
  readonly jwtSecret: string;
  readonly accessTokenTtlSeconds: number;
  readonly refreshTokenTtlSeconds: number;
  readonly cookieSecure: boolean;
  readonly cookieSameSite: CookieSameSite;
  readonly corsOrigin: string;
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
  readonly adminEmail: string;
  readonly adminUsername: string;
  readonly adminPassword: string;
}

const parsePositiveInt = (raw: string | undefined, fallback: number, name: string): number => {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid environment variable ${name}: expected positive integer, got "${raw}"`);
  }
  return parsed;
};

const parseBoolean = (raw: string | undefined, fallback: boolean): boolean => {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') {
    return true;
  }
  if (normalized === 'false' || normalized === '0') {
    return false;
  }
  throw new Error(`Invalid boolean environment variable value: "${raw}"`);
};

const parseSameSite = (raw: string | undefined): CookieSameSite => {
  if (raw === undefined || raw.trim() === '') {
    return 'Lax';
  }
  if (raw === 'Lax' || raw === 'Strict' || raw === 'None') {
    return raw;
  }
  throw new Error(`Invalid COOKIE_SAME_SITE: expected Lax | Strict | None, got "${raw}"`);
};

const readRequiredString = (
  env: Readonly<Record<string, string | undefined>>,
  key: string,
  devFallback: string,
  isProduction: boolean,
): string => {
  const value = env[key];
  if (value !== undefined && value.trim() !== '') {
    return value;
  }
  if (isProduction) {
    throw new Error(`Missing required environment variable in production: ${key}`);
  }
  return devFallback;
};

export const loadEnvConfig = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): EnvConfig => {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';

  return Object.freeze({
    nodeEnv,
    host: env.HOST ?? '0.0.0.0',
    port: parsePositiveInt(env.PORT, 3000, 'PORT'),
    dbPath: env.DB_PATH ?? './storage/database.sqlite',
    storagePath: env.STORAGE_PATH ?? './storage',
    maxVideoUploadBytes: parsePositiveInt(
      env.MAX_VIDEO_UPLOAD_BYTES,
      512 * 1024 * 1024,
      'MAX_VIDEO_UPLOAD_BYTES',
    ),
    passwordPepper: readRequiredString(
      env,
      'PASSWORD_PEPPER',
      'dev-only-insecure-pepper-change-in-prod',
      isProduction,
    ),
    jwtSecret: readRequiredString(
      env,
      'JWT_SECRET',
      'dev-only-insecure-jwt-secret-change-in-prod',
      isProduction,
    ),
    accessTokenTtlSeconds: parsePositiveInt(
      env.ACCESS_TOKEN_TTL_SECONDS,
      900,
      'ACCESS_TOKEN_TTL_SECONDS',
    ),
    refreshTokenTtlSeconds: parsePositiveInt(
      env.REFRESH_TOKEN_TTL_SECONDS,
      604800,
      'REFRESH_TOKEN_TTL_SECONDS',
    ),
    cookieSecure: parseBoolean(env.COOKIE_SECURE, false),
    cookieSameSite: parseSameSite(env.COOKIE_SAME_SITE),
    corsOrigin: env.CORS_ORIGIN ?? 'http://localhost:5173',
    ffmpegPath: env.FFMPEG_PATH ?? '/usr/bin/ffmpeg',
    ffprobePath: env.FFPROBE_PATH ?? '/usr/bin/ffprobe',
    adminEmail: env.ADMIN_EMAIL ?? 'admin@example.com',
    adminUsername: env.ADMIN_USERNAME ?? 'admin',
    adminPassword: readRequiredString(
      env,
      'ADMIN_PASSWORD',
      'ChangeMeStrongPassword123!',
      isProduction,
    ),
  });
};
