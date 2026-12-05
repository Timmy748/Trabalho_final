import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allMigrations } from '../migrations/index.ts';
import { createPasswordHasherAdapter } from '../src/adapters/password-hasher.ts';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  createTokenAdapter,
} from '../src/adapters/token.ts';
import { createRequestListener, createRouter, get, type Router } from '../src/core/router/router.ts';
import { openDatabase } from '../src/infra/db/connection.ts';
import { runMigrations } from '../src/infra/db/migrator.ts';
import { createUnitOfWork } from '../src/infra/db/uow.ts';
import {
  createAuthMiddlewares,
  createAuthUsersSqlRepository,
  createCorsMiddleware,
  createRefreshTokensRepository,
  registerAuthRoutes,
  type AuthCookieSettings,
  type AuthResponseDto,
  type AuthState,
  type OptionalAuthState,
} from '../src/modules/auth/index.ts';

interface TestHarness {
  readonly baseUrl: string;
  readonly dbPath: string;
  readonly close: () => Promise<void>;
  readonly setNow: (date: Date) => void;
}

interface ErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

const DEFAULT_COOKIE_SETTINGS: AuthCookieSettings = Object.freeze({
  accessTokenTtlSeconds: 900,
  refreshTokenTtlSeconds: 604800,
  cookieSecure: false,
  cookieSameSite: 'Lax',
});

const createTestHarness = async (options?: {
  readonly corsOrigin?: string;
  readonly accessTokenTtlSeconds?: number;
  readonly refreshTokenTtlSeconds?: number;
}): Promise<TestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-auth-test-'));
  const dbPath = join(tempDir, 'auth.sqlite');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  let currentTime = new Date('2026-05-01T12:00:00.000Z');
  const now = (): Date => currentTime;

  const passwordHasher = createPasswordHasherAdapter({
    pepper: 'test-pepper-secret',
    memoryCost: 1024,
    timeCost: 1,
    parallelism: 1,
  });

  const cookieSettings: AuthCookieSettings = {
    accessTokenTtlSeconds: options?.accessTokenTtlSeconds ?? DEFAULT_COOKIE_SETTINGS.accessTokenTtlSeconds,
    refreshTokenTtlSeconds:
      options?.refreshTokenTtlSeconds ?? DEFAULT_COOKIE_SETTINGS.refreshTokenTtlSeconds,
    cookieSecure: false,
    cookieSameSite: 'Lax',
  };

  const tokenAdapter = createTokenAdapter({
    jwtSecret: 'test-jwt-secret-key-for-auth-tests',
    accessTokenTtlSeconds: cookieSettings.accessTokenTtlSeconds,
  });

  // Verify superset UoW registry is assignable directly without type assertions.
  const withUoW = createUnitOfWork(dbPath, {
    users: createAuthUsersSqlRepository,
    refreshTokens: createRefreshTokensRepository,
    extraPlaceholder: () => ({ ok: true }),
  });

  const { optionalAuth, requireAuth, requireAdmin } = createAuthMiddlewares(tokenAdapter);
  const corsMiddleware = createCorsMiddleware(options?.corsOrigin ?? 'http://localhost:5173');

  let router: Router = createRouter({
    globalMiddlewares: [corsMiddleware],
  });

  router = registerAuthRoutes(router, {
    withUoW,
    passwordHasher,
    tokenAdapter,
    config: cookieSettings,
    now,
  });

  router = get<undefined, undefined, undefined, AuthState>(router, '/protected', {
    middlewares: [requireAuth],
    handler: (ctx) => ({
      status: 200,
      body: {
        auth: ctx.state.auth,
      },
    }),
  });

  router = get<undefined, undefined, undefined, AuthState>(router, '/admin-only', {
    middlewares: [requireAuth, requireAdmin],
    handler: (ctx) => ({
      status: 200,
      body: {
        adminId: ctx.state.auth.userId,
      },
    }),
  });

  router = get<undefined, undefined, undefined, AuthState>(router, '/admin-direct', {
    middlewares: [requireAdmin],
    handler: (ctx) => ({
      status: 200,
      body: { adminId: ctx.state.auth.userId },
    }),
  });

  router = get<undefined, undefined, undefined, OptionalAuthState>(router, '/public-optional', {
    middlewares: [optionalAuth],
    handler: (ctx) => ({
      status: 200,
      body: {
        authenticated: ctx.state.auth !== undefined,
        auth: ctx.state.auth ?? null,
      },
    }),
  });

  const server = http.createServer(createRequestListener(router));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    dbPath,
    setNow: (date: Date): void => {
      currentTime = date;
    },
    close: async (): Promise<void> => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err !== undefined) {
            reject(err);
            return;
          }
          resolve();
        });
      });
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
};

const extractCookieMap = (setCookieHeaders: readonly string[]): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const header of setCookieHeaders) {
    const firstPart = header.split(';')[0] ?? '';
    const eqIndex = firstPart.indexOf('=');
    if (eqIndex > 0) {
      const name = firstPart.slice(0, eqIndex).trim();
      const val = decodeURIComponent(firstPart.slice(eqIndex + 1).trim());
      result[name] = val;
    }
  }
  return result;
};

const buildCookieHeader = (cookies: Readonly<Record<string, string>>): string =>
  Object.entries(cookies)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('; ');

describe('auth module & middlewares', () => {
  it('registers a student, returns public DTO + HttpOnly cookies, and rejects duplicate email/username with 409', async () => {
    const harness = await createTestHarness();
    try {
      const registerRes = await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: '  Alice@Example.com ',
          username: 'alice',
          password: 'StrongPassword123!',
        }),
      });

      assert.equal(registerRes.status, 201);
      const setCookies = registerRes.headers.getSetCookie();
      assert.equal(setCookies.length, 2);
      assert.ok(setCookies.some((c) => c.startsWith(`${ACCESS_TOKEN_COOKIE}=`) && c.includes('HttpOnly') && c.includes('SameSite=Lax')));
      assert.ok(setCookies.some((c) => c.startsWith(`${REFRESH_TOKEN_COOKIE}=`) && c.includes('HttpOnly') && c.includes('SameSite=Lax')));

      const body = (await registerRes.json()) as AuthResponseDto;
      assert.equal(body.user.email, 'alice@example.com');
      assert.equal(body.user.username, 'alice');
      assert.equal(body.user.role, 'student');
      assert.equal(body.user.active, true);
      assert.equal('passwordHash' in body.user, false);
      assert.equal('password_hash' in body.user, false);
      assert.ok(body.access_token.length > 20);
      assert.ok(body.refresh_token.length > 20);

      // Duplicate email (different casing) -> 409 Conflict
      const dupEmailRes = await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'alice@example.com',
          username: 'alice_other',
          password: 'StrongPassword123!',
        }),
      });
      assert.equal(dupEmailRes.status, 409);
      const dupEmailErr = (await dupEmailRes.json()) as ErrorPayload;
      assert.equal(dupEmailErr.error.code, 'CONFLICT');

      // Duplicate username -> 409 Conflict
      const dupUserRes = await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'alice2@example.com',
          username: 'alice',
          password: 'StrongPassword123!',
        }),
      });
      assert.equal(dupUserRes.status, 409);

      // Invalid payload -> 400 Validation Error
      const invalidRes = await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'not-an-email',
          username: 'a',
          password: 'short',
        }),
      });
      assert.equal(invalidRes.status, 400);
      const invalidErr = (await invalidRes.json()) as ErrorPayload;
      assert.equal(invalidErr.error.code, 'VALIDATION_ERROR');
    } finally {
      await harness.close();
    }
  });

  it('logs in with valid credentials, rejects invalid password (401), and blocks inactive users (403)', async () => {
    const harness = await createTestHarness();
    try {
      await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bob@example.com',
          username: 'bob',
          password: 'SecretPassword123!',
        }),
      });

      const loginRes = await fetch(`${harness.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'BOB@example.com',
          password: 'SecretPassword123!',
        }),
      });
      assert.equal(loginRes.status, 200);
      const loginBody = (await loginRes.json()) as AuthResponseDto;
      assert.equal(loginBody.user.email, 'bob@example.com');
      assert.equal(loginRes.headers.getSetCookie().length, 2);

      const wrongPassRes = await fetch(`${harness.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bob@example.com',
          password: 'WrongPassword123!',
        }),
      });
      assert.equal(wrongPassRes.status, 401);

      const unknownEmailRes = await fetch(`${harness.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'missing@example.com',
          password: 'SecretPassword123!',
        }),
      });
      assert.equal(unknownEmailRes.status, 401);

      // Deactivate user in SQLite
      const db = openDatabase(harness.dbPath);
      try {
        db.prepare('UPDATE users SET active = 0 WHERE email = ?').run('bob@example.com');
      } finally {
        db.close();
      }

      // Wrong password on inactive user still returns 401
      const inactiveWrongPass = await fetch(`${harness.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bob@example.com',
          password: 'WrongPassword123!',
        }),
      });
      assert.equal(inactiveWrongPass.status, 401);

      // Valid password on inactive user returns 403 Forbidden
      const inactiveValidPass = await fetch(`${harness.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bob@example.com',
          password: 'SecretPassword123!',
        }),
      });
      assert.equal(inactiveValidPass.status, 403);
      const inactiveErr = (await inactiveValidPass.json()) as ErrorPayload;
      assert.equal(inactiveErr.error.code, 'FORBIDDEN');
    } finally {
      await harness.close();
    }
  });

  it('supports cookie-only incognito flow: protected route, empty-body refresh rotation, and logout', async () => {
    const harness = await createTestHarness();
    try {
      const regRes = await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'cookie@example.com',
          username: 'cookieuser',
          password: 'CookiePassword123!',
        }),
      });
      assert.equal(regRes.status, 201);

      const initialCookies = extractCookieMap(regRes.headers.getSetCookie());
      const initialRefresh = initialCookies[REFRESH_TOKEN_COOKIE];
      assert.ok(initialRefresh);

      // Access protected route using ONLY HttpOnly cookie (no Authorization header)
      const protectedRes = await fetch(`${harness.baseUrl}/protected`, {
        headers: { Cookie: buildCookieHeader(initialCookies) },
      });
      assert.equal(protectedRes.status, 200);
      const protectedJson = (await protectedRes.json()) as {
        readonly auth: { readonly userId: number; readonly role: string; readonly email: string };
      };
      assert.equal(protectedJson.auth.email, 'cookie@example.com');
      assert.equal(protectedJson.auth.role, 'student');

      // Refresh using ONLY cookie and empty request body
      const refreshRes = await fetch(`${harness.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: buildCookieHeader(initialCookies) },
      });
      assert.equal(refreshRes.status, 200);
      const refreshedCookies = extractCookieMap(refreshRes.headers.getSetCookie());
      const rotatedRefresh = refreshedCookies[REFRESH_TOKEN_COOKIE];
      assert.ok(rotatedRefresh);
      assert.notEqual(rotatedRefresh, initialRefresh);

      // Reuse of old refresh token (either via cookie or body) must be rejected with 401
      const reuseCookieRes = await fetch(`${harness.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: `${REFRESH_TOKEN_COOKIE}=${encodeURIComponent(initialRefresh)}` },
      });
      assert.equal(reuseCookieRes.status, 401);

      const reuseBodyRes = await fetch(`${harness.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: initialRefresh }),
      });
      assert.equal(reuseBodyRes.status, 401);

      // Logout using ONLY cookies and empty body
      const logoutRes = await fetch(`${harness.baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { Cookie: buildCookieHeader(refreshedCookies) },
      });
      assert.equal(logoutRes.status, 200);
      assert.deepEqual(await logoutRes.json(), { ok: true });

      const clearedHeaders = logoutRes.headers.getSetCookie();
      assert.equal(clearedHeaders.length, 2);
      assert.ok(clearedHeaders.every((c) => c.includes('Max-Age=0') && c.includes('HttpOnly')));

      // Rotated refresh token is now revoked and cannot refresh
      const afterLogoutRefresh = await fetch(`${harness.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: rotatedRefresh }),
      });
      assert.equal(afterLogoutRefresh.status, 401);
    } finally {
      await harness.close();
    }
  });

  it('rejects expired or missing refresh tokens and enforces logout auth', async () => {
    const harness = await createTestHarness({ refreshTokenTtlSeconds: 60 });
    try {
      const regRes = await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'expiry@example.com',
          username: 'expiryuser',
          password: 'Password12345!',
        }),
      });
      const regBody = (await regRes.json()) as AuthResponseDto;

      // Logout without credentials -> 401
      const unauthLogout = await fetch(`${harness.baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: regBody.refresh_token }),
      });
      assert.equal(unauthLogout.status, 401);

      // Refresh with missing token -> 401
      const missingRefresh = await fetch(`${harness.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(missingRefresh.status, 401);

      // Advance clock past refresh TTL (61s) -> 401
      harness.setNow(new Date('2026-05-01T12:01:01.000Z'));
      const expiredRefresh = await fetch(`${harness.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: regBody.refresh_token }),
      });
      assert.equal(expiredRefresh.status, 401);
    } finally {
      await harness.close();
    }
  });

  it('enforces requireAuth, requireAdmin, optionalAuth, and CORS headers', async () => {
    const harness = await createTestHarness({
      corsOrigin: 'http://localhost:5173, http://127.0.0.1:4173',
    });

    try {
      // Preflight OPTIONS
      const preflightRes = await fetch(`${harness.baseUrl}/auth/login`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://127.0.0.1:4173' },
      });
      assert.equal(preflightRes.status, 204);
      assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'http://127.0.0.1:4173');
      assert.equal(preflightRes.headers.get('access-control-allow-credentials'), 'true');
      assert.ok(preflightRes.headers.get('access-control-allow-headers')?.includes('Authorization'));
      assert.equal(preflightRes.headers.get('vary'), 'Origin');

      // Register student
      const regRes = await fetch(`${harness.baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'student@example.com',
          username: 'student1',
          password: 'Password12345!',
        }),
      });
      const studentAuth = (await regRes.json()) as AuthResponseDto;

      // requireAuth rejects missing / invalid / malformed bearer, including CORS headers on 401
      const noAuthProtected = await fetch(`${harness.baseUrl}/protected`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      assert.equal(noAuthProtected.status, 401);
      assert.equal(noAuthProtected.headers.get('access-control-allow-origin'), 'http://localhost:5173');
      assert.equal(noAuthProtected.headers.get('access-control-allow-credentials'), 'true');

      const badBearer = await fetch(`${harness.baseUrl}/protected`, {
        headers: { Authorization: 'Bearer invalid.jwt.token' },
      });
      assert.equal(badBearer.status, 401);

      // requireAuth succeeds with Bearer token
      const validBearer = await fetch(`${harness.baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${studentAuth.access_token}` },
      });
      assert.equal(validBearer.status, 200);

      // requireAdmin rejects student with 403 and unauthenticated with 401
      const studentAdminRes = await fetch(`${harness.baseUrl}/admin-only`, {
        headers: { Authorization: `Bearer ${studentAuth.access_token}` },
      });
      assert.equal(studentAdminRes.status, 403);

      const directUnauthAdmin = await fetch(`${harness.baseUrl}/admin-direct`);
      assert.equal(directUnauthAdmin.status, 401);

      // Promote student to admin in DB and login as admin
      const db = openDatabase(harness.dbPath);
      try {
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run('admin', studentAuth.user.id);
      } finally {
        db.close();
      }

      const adminLoginRes = await fetch(`${harness.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'student@example.com',
          password: 'Password12345!',
        }),
      });
      const adminAuth = (await adminLoginRes.json()) as AuthResponseDto;

      const adminAllowedRes = await fetch(`${harness.baseUrl}/admin-only`, {
        headers: { Authorization: `Bearer ${adminAuth.access_token}` },
      });
      assert.equal(adminAllowedRes.status, 200);
      assert.deepEqual(await adminAllowedRes.json(), { adminId: adminAuth.user.id });

      // optionalAuth: anonymous, stale cookie, and valid token
      const anonOpt = await fetch(`${harness.baseUrl}/public-optional`);
      assert.equal(anonOpt.status, 200);
      assert.deepEqual(await anonOpt.json(), { authenticated: false, auth: null });

      const staleCookieOpt = await fetch(`${harness.baseUrl}/public-optional`, {
        headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=expired-or-stale-token` },
      });
      assert.equal(staleCookieOpt.status, 200);
      assert.deepEqual(await staleCookieOpt.json(), { authenticated: false, auth: null });

      const validOpt = await fetch(`${harness.baseUrl}/public-optional`, {
        headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${encodeURIComponent(adminAuth.access_token)}` },
      });
      assert.equal(validOpt.status, 200);
      const validOptBody = (await validOpt.json()) as {
        readonly authenticated: boolean;
        readonly auth: { readonly userId: number; readonly role: string; readonly email: string } | null;
      };
      assert.equal(validOptBody.authenticated, true);
      assert.equal(validOptBody.auth?.role, 'admin');
    } finally {
      await harness.close();
    }
  });
});
