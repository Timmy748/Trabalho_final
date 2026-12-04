import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { allMigrations } from '../migrations/index.js';
import type { ClearAuthCookieConfig } from '../src/adapters/cookies.js';
import { createPasswordHasherAdapter } from '../src/adapters/password-hasher.js';
import {
  createRequestListener,
  createRouter,
  type Middleware,
} from '../src/core/router/router.js';
import { openDatabase } from '../src/infra/db/connection.js';
import { runMigrations } from '../src/infra/db/migrator.js';
import { createUnitOfWork } from '../src/infra/db/uow.js';
import type {
  PaginatedUsersDto,
  PublicUserDto,
  UserPlanDto,
  UserWithActivePlanDto,
} from '../src/modules/users/dtos.js';
import {
  createUserPlansRepository,
  createUsersRepository,
} from '../src/modules/users/repository.js';
import {
  registerUsersRoutes,
  type AuthenticatedRouteState,
} from '../src/modules/users/routes.js';
import { forbiddenError, unauthorizedError } from '../src/shared/errors.js';
import { addSecondsSaoPauloIso, nowSaoPauloIso } from '../src/shared/time.js';

interface TestApp {
  readonly baseUrl: string;
  readonly dbPath: string;
  readonly passwordHasher: ReturnType<typeof createPasswordHasherAdapter>;
  readonly close: () => Promise<void>;
}

interface ErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

const FIXED_NOW = new Date('2026-12-04T15:00:00.000-03:00');
const TEST_PEPPER = 'test-users-pepper-secret';
const COOKIE_CONFIG: ClearAuthCookieConfig = {
  secure: false,
  sameSite: 'Lax',
  path: '/',
};

let tempDirs: readonly string[] = [];

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  tempDirs = [];
});

const createTestApp = async (fixedNow: Date = FIXED_NOW): Promise<TestApp> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-users-test-'));
  tempDirs = [...tempDirs, tempDir];
  const dbPath = join(tempDir, 'users.sqlite');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  // Include an extra repository to verify composition-root superset compatibility
  const withUoW = createUnitOfWork(dbPath, {
    users: createUsersRepository,
    userPlans: createUserPlansRepository,
    health: () => ({ ok: (): boolean => true }),
  });

  const passwordHasher = createPasswordHasherAdapter({
    pepper: TEST_PEPPER,
    memoryCost: 1024,
    timeCost: 1,
    parallelism: 1,
  });

  // Test auth middlewares simulating `x-test-user` header: "<id>:<role>:<email>"
  const requireAuth: Middleware = (ctx, next) => {
    const rawHeader = ctx.request.headers['x-test-user'];
    if (typeof rawHeader !== 'string' || rawHeader.trim() === '') {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Authentication required');
    }
    const [rawId, rawRole, rawEmail] = rawHeader.split(':');
    const userId = Number(rawId);
    if (!Number.isInteger(userId) || userId <= 0 || rawRole === undefined || rawEmail === undefined) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Invalid auth token');
    }

    return next({
      auth: {
        userId,
        role: rawRole,
        email: rawEmail,
      },
    });
  };

  const requireAdmin: Middleware<AuthenticatedRouteState> = (
    ctx,
    next,
  ) => {
    if (ctx.state.auth.role !== 'admin') {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw forbiddenError('Admin access required');
    }
    return next();
  };

  const router = registerUsersRoutes(createRouter(), {
    withUoW,
    passwordHasher,
    cookieConfig: COOKIE_CONFIG,
    requireAuth,
    requireAdmin,
    now: () => fixedNow,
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
    passwordHasher,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err !== undefined) {
            reject(err);
            return;
          }
          resolve();
        });
      }),
  };
};

const seedUser = async (
  app: TestApp,
  input: {
    readonly email: string;
    readonly username: string;
    readonly password?: string;
    readonly role?: 'student' | 'admin';
    readonly active?: boolean;
    readonly profilePicture?: string | null;
    readonly preferences?: Readonly<Record<string, string | boolean | number>>;
  },
): Promise<number> => {
  const passwordHash = await app.passwordHasher.hash(input.password ?? 'Password123!');
  const db = openDatabase(app.dbPath);
  try {
    const repo = createUsersRepository(db);
    const createdAt = nowSaoPauloIso(FIXED_NOW);
    const created = repo.createUser({
      email: input.email,
      username: input.username,
      passwordHash,
      profilePicture: input.profilePicture ?? null,
      preferences: input.preferences ?? {},
      role: input.role ?? 'student',
      active: input.active ?? true,
      createdAt,
      updatedAt: createdAt,
    });
    return created.id;
  } finally {
    db.close();
  }
};

const seedPlan = (app: TestApp, name: string, value: number): number => {
  const db = openDatabase(app.dbPath);
  try {
    const nowIso = nowSaoPauloIso(FIXED_NOW);
    const result = db
      .prepare('INSERT INTO plans (name, value, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(name, value, nowIso, nowIso);
    return Number(result.lastInsertRowid);
  } finally {
    db.close();
  }
};

const seedCourseAndLinkToPlan = (app: TestApp, planId: number, slug: string): number => {
  const db = openDatabase(app.dbPath);
  try {
    const nowIso = nowSaoPauloIso(FIXED_NOW);
    const courseResult = db
      .prepare(
        'INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(`Course ${slug}`, slug, 'Description', null, nowIso, nowIso);
    const courseId = Number(courseResult.lastInsertRowid);
    db.prepare('INSERT INTO plan_courses (plan_id, course_id) VALUES (?, ?)').run(planId, courseId);
    return courseId;
  } finally {
    db.close();
  }
};

const authHeaderFor = (id: number, role: 'student' | 'admin', email: string): string =>
  `${id}:${role}:${email}`;

describe('users module integration', () => {
  it('handles GET /users/me precedence over /users/:user_id, returns active_plan or null, and enforces auth', async () => {
    const app = await createTestApp();
    try {
      const studentId = await seedUser(app, {
        email: 'alice@example.com',
        username: 'alice',
        role: 'student',
        preferences: { theme: 'dark' },
        profilePicture: '/avatars/alice.png',
      });
      const planId = seedPlan(app, 'Pro Annual', 299.9);

      // Unauthenticated -> 401
      const unauthRes = await fetch(`${app.baseUrl}/users/me`);
      assert.equal(unauthRes.status, 401);

      // Authenticated student with no plan -> 200 (proves /users/me precedes /users/:user_id)
      const meNoPlanRes = await fetch(`${app.baseUrl}/users/me`, {
        headers: { 'x-test-user': authHeaderFor(studentId, 'student', 'alice@example.com') },
      });
      assert.equal(meNoPlanRes.status, 200);
      const meNoPlan = (await meNoPlanRes.json()) as UserWithActivePlanDto &
        Readonly<Record<string, unknown>>;
      assert.equal(meNoPlan.id, studentId);
      assert.equal(meNoPlan.email, 'alice@example.com');
      assert.equal(meNoPlan.username, 'alice');
      assert.equal(meNoPlan.profile_picture, '/avatars/alice.png');
      assert.deepEqual(meNoPlan.preferences, { theme: 'dark' });
      assert.equal(meNoPlan.active_plan, null);
      assert.equal('passwordHash' in meNoPlan, false);
      assert.equal('password_hash' in meNoPlan, false);

      // Insert an expired plan -> active_plan must still be null
      const db = openDatabase(app.dbPath);
      try {
        const plansRepo = createUserPlansRepository(db);
        plansRepo.createUserPlan({
          userId: studentId,
          planId,
          paymentValue: 299.9,
          createdAt: addSecondsSaoPauloIso(FIXED_NOW, -86400 * 60),
          expiresAt: addSecondsSaoPauloIso(FIXED_NOW, -1),
        });
      } finally {
        db.close();
      }

      const meExpiredPlanRes = await fetch(`${app.baseUrl}/users/me`, {
        headers: { 'x-test-user': authHeaderFor(studentId, 'student', 'alice@example.com') },
      });
      assert.equal(meExpiredPlanRes.status, 200);
      const meExpired = (await meExpiredPlanRes.json()) as UserWithActivePlanDto;
      assert.equal(meExpired.active_plan, null);

      // Insert an active plan -> active_plan is returned
      const activeExpiresAt = addSecondsSaoPauloIso(FIXED_NOW, 86400 * 30);
      const db2 = openDatabase(app.dbPath);
      try {
        const plansRepo = createUserPlansRepository(db2);
        plansRepo.createUserPlan({
          userId: studentId,
          planId,
          paymentValue: 299.9,
          createdAt: nowSaoPauloIso(FIXED_NOW),
          expiresAt: activeExpiresAt,
        });
      } finally {
        db2.close();
      }

      const meActivePlanRes = await fetch(`${app.baseUrl}/users/me`, {
        headers: { 'x-test-user': authHeaderFor(studentId, 'student', 'alice@example.com') },
      });
      assert.equal(meActivePlanRes.status, 200);
      const meActive = (await meActivePlanRes.json()) as UserWithActivePlanDto;
      assert.notEqual(meActive.active_plan, null);
      if (meActive.active_plan !== null) {
        assert.equal(meActive.active_plan.plan_id, planId);
        assert.equal(meActive.active_plan.plan_name, 'Pro Annual');
        assert.equal(meActive.active_plan.expires_at, activeExpiresAt);
      }
    } finally {
      await app.close();
    }
  });

  it('handles PATCH /users/me profile updates, password hashing, current_password check, and 409 username conflict', async () => {
    const app = await createTestApp();
    try {
      const aliceId = await seedUser(app, {
        email: 'alice@example.com',
        username: 'alice',
        password: 'OldPassword123!',
      });
      await seedUser(app, {
        email: 'bob@example.com',
        username: 'bob',
      });

      const aliceAuth = authHeaderFor(aliceId, 'student', 'alice@example.com');

      // Update username, preferences, profile_picture
      const patchRes = await fetch(`${app.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user': aliceAuth,
        },
        body: JSON.stringify({
          username: 'alice_updated',
          preferences: { autoplay: true, playbackSpeed: 1.5 },
          profile_picture: 'https://cdn.example.com/alice.jpg',
        }),
      });
      assert.equal(patchRes.status, 200);
      const updated = (await patchRes.json()) as PublicUserDto;
      assert.equal(updated.username, 'alice_updated');
      assert.deepEqual(updated.preferences, { autoplay: true, playbackSpeed: 1.5 });
      assert.equal(updated.profile_picture, 'https://cdn.example.com/alice.jpg');

      // Clear profile_picture with null
      const clearPicRes = await fetch(`${app.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user': aliceAuth,
        },
        body: JSON.stringify({ profile_picture: null }),
      });
      assert.equal(clearPicRes.status, 200);
      assert.equal(((await clearPicRes.json()) as PublicUserDto).profile_picture, null);

      // Wrong current_password -> 401
      const wrongCurrentPwdRes = await fetch(`${app.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user': aliceAuth,
        },
        body: JSON.stringify({
          current_password: 'WrongPassword!',
          password: 'NewPassword456!',
        }),
      });
      assert.equal(wrongCurrentPwdRes.status, 401);

      // Update password with valid current_password -> 200 and hash verified
      const goodPwdRes = await fetch(`${app.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user': aliceAuth,
        },
        body: JSON.stringify({
          current_password: 'OldPassword123!',
          password: 'NewPassword456!',
        }),
      });
      assert.equal(goodPwdRes.status, 200);

      const db = openDatabase(app.dbPath);
      try {
        const stored = createUsersRepository(db).findByEmail('alice@example.com');
        assert.notEqual(stored, null);
        assert.equal(
          await app.passwordHasher.verify('NewPassword456!', stored?.passwordHash ?? ''),
          true,
        );
      } finally {
        db.close();
      }

      // Duplicate username -> 409 Conflict
      const conflictRes = await fetch(`${app.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user': aliceAuth,
        },
        body: JSON.stringify({ username: 'bob' }),
      });
      assert.equal(conflictRes.status, 409);
      const conflictPayload = (await conflictRes.json()) as ErrorPayload;
      assert.equal(conflictPayload.error.code, 'CONFLICT');

      // Short password -> 400 VALIDATION_ERROR
      const shortPwdRes = await fetch(`${app.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user': aliceAuth,
        },
        body: JSON.stringify({ password: 'short' }),
      });
      assert.equal(shortPwdRes.status, 400);
    } finally {
      await app.close();
    }
  });

  it('handles DELETE /users/me soft delete, revokes all user refresh tokens, and clears cookies', async () => {
    const app = await createTestApp();
    try {
      const aliceId = await seedUser(app, { email: 'alice@example.com', username: 'alice' });
      const bobId = await seedUser(app, { email: 'bob@example.com', username: 'bob' });

      const db = openDatabase(app.dbPath);
      try {
        const nowIso = nowSaoPauloIso(FIXED_NOW);
        const expiresIso = addSecondsSaoPauloIso(FIXED_NOW, 86400);
        db.prepare(
          'INSERT INTO refresh_token (token_hash, user_id, revoked, expires_at, created_at) VALUES (?, ?, 0, ?, ?)',
        ).run('hash-alice-1', aliceId, expiresIso, nowIso);
        db.prepare(
          'INSERT INTO refresh_token (token_hash, user_id, revoked, expires_at, created_at) VALUES (?, ?, 0, ?, ?)',
        ).run('hash-alice-2', aliceId, expiresIso, nowIso);
        db.prepare(
          'INSERT INTO refresh_token (token_hash, user_id, revoked, expires_at, created_at) VALUES (?, ?, 0, ?, ?)',
        ).run('hash-bob-1', bobId, expiresIso, nowIso);
      } finally {
        db.close();
      }

      const deleteRes = await fetch(`${app.baseUrl}/users/me`, {
        method: 'DELETE',
        headers: { 'x-test-user': authHeaderFor(aliceId, 'student', 'alice@example.com') },
      });
      assert.equal(deleteRes.status, 200);
      assert.deepEqual(await deleteRes.json(), { deleted: true });

      const setCookies = deleteRes.headers.getSetCookie();
      assert.equal(setCookies.length, 2);
      assert.equal(setCookies.some((c) => c.startsWith('access_token=;') && c.includes('Max-Age=0')), true);
      assert.equal(setCookies.some((c) => c.startsWith('refresh_token=;') && c.includes('Max-Age=0')), true);

      const dbVerify = openDatabase(app.dbPath);
      try {
        const alice = createUsersRepository(dbVerify).findById(aliceId);
        assert.equal(alice?.active, false);

        const aliceTokens = dbVerify
          .prepare('SELECT revoked FROM refresh_token WHERE user_id = ?')
          .all(aliceId) as readonly Readonly<Record<string, unknown>>[];
        assert.equal(aliceTokens.length, 2);
        assert.equal(aliceTokens.every((t) => Number(t.revoked) === 1), true);

        const bobToken = dbVerify
          .prepare('SELECT revoked FROM refresh_token WHERE user_id = ?')
          .get(bobId) as Readonly<Record<string, unknown>> | undefined;
        assert.equal(Number(bobToken?.revoked), 0);
      } finally {
        dbVerify.close();
      }

      // Subsequent GET /users/me rejects inactive user
      const meAfterDeleteRes = await fetch(`${app.baseUrl}/users/me`, {
        headers: { 'x-test-user': authHeaderFor(aliceId, 'student', 'alice@example.com') },
      });
      assert.equal(meAfterDeleteRes.status, 401);
    } finally {
      await app.close();
    }
  });

  it('enforces admin role (403 for student) and supports pagination + filters on GET /users', async () => {
    const app = await createTestApp();
    try {
      const adminId = await seedUser(app, {
        email: 'admin@example.com',
        username: 'admin_root',
        role: 'admin',
      });
      const s1Id = await seedUser(app, {
        email: 'student1@example.com',
        username: 'student_one',
        role: 'student',
        active: true,
      });
      await seedUser(app, {
        email: 'student2@example.com',
        username: 'student_two',
        role: 'student',
        active: false,
      });
      await seedUser(app, {
        email: 'carol_100%@example.com',
        username: 'carol_special',
        role: 'student',
        active: true,
      });

      // Student receives 403 on all admin endpoints
      const studentAuth = authHeaderFor(s1Id, 'student', 'student1@example.com');
      const studentListRes = await fetch(`${app.baseUrl}/users`, {
        headers: { 'x-test-user': studentAuth },
      });
      assert.equal(studentListRes.status, 403);

      const studentGetRes = await fetch(`${app.baseUrl}/users/${s1Id}`, {
        headers: { 'x-test-user': studentAuth },
      });
      assert.equal(studentGetRes.status, 403);

      const studentPatchRes = await fetch(`${app.baseUrl}/users/${s1Id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-test-user': studentAuth },
        body: JSON.stringify({ role: 'admin' }),
      });
      assert.equal(studentPatchRes.status, 403);

      const studentPlanRes = await fetch(`${app.baseUrl}/users/${s1Id}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': studentAuth },
        body: JSON.stringify({ plan_id: 1, payment_value: 10 }),
      });
      assert.equal(studentPlanRes.status, 403);

      // Admin pagination
      const adminAuth = authHeaderFor(adminId, 'admin', 'admin@example.com');
      const page1Res = await fetch(`${app.baseUrl}/users?page=1&limit=2`, {
        headers: { 'x-test-user': adminAuth },
      });
      assert.equal(page1Res.status, 200);
      const page1 = (await page1Res.json()) as PaginatedUsersDto;
      assert.equal(page1.total, 4);
      assert.equal(page1.page, 1);
      assert.equal(page1.limit, 2);
      assert.equal(page1.total_pages, 2);
      assert.equal(page1.items.length, 2);

      // Filter by role=student & active=true
      const filteredRes = await fetch(`${app.baseUrl}/users?role=student&active=true`, {
        headers: { 'x-test-user': adminAuth },
      });
      assert.equal(filteredRes.status, 200);
      const filtered = (await filteredRes.json()) as PaginatedUsersDto;
      assert.equal(filtered.total, 2);
      assert.deepEqual(
        filtered.items.map((u) => u.username),
        ['student_one', 'carol_special'],
      );

      // Search escaping literal '%' wildcard
      const searchRes = await fetch(`${app.baseUrl}/users?search=${encodeURIComponent('100%')}`, {
        headers: { 'x-test-user': adminAuth },
      });
      assert.equal(searchRes.status, 200);
      const searched = (await searchRes.json()) as PaginatedUsersDto;
      assert.equal(searched.total, 1);
      assert.equal(searched.items[0]?.username, 'carol_special');
    } finally {
      await app.close();
    }
  });

  it('supports GET /users/:user_id and PATCH /users/:user_id (Admin)', async () => {
    const app = await createTestApp();
    try {
      const adminId = await seedUser(app, {
        email: 'admin@example.com',
        username: 'admin_root',
        role: 'admin',
      });
      const targetId = await seedUser(app, {
        email: 'target@example.com',
        username: 'target_user',
        role: 'student',
      });

      const adminAuth = authHeaderFor(adminId, 'admin', 'admin@example.com');

      // 404 for unknown user
      const missingRes = await fetch(`${app.baseUrl}/users/9999`, {
        headers: { 'x-test-user': adminAuth },
      });
      assert.equal(missingRes.status, 404);

      // 400 for invalid user_id param
      const invalidIdRes = await fetch(`${app.baseUrl}/users/not-a-number`, {
        headers: { 'x-test-user': adminAuth },
      });
      assert.equal(invalidIdRes.status, 400);

      // 200 for existing user
      const foundRes = await fetch(`${app.baseUrl}/users/${targetId}`, {
        headers: { 'x-test-user': adminAuth },
      });
      assert.equal(foundRes.status, 200);
      const found = (await foundRes.json()) as UserWithActivePlanDto;
      assert.equal(found.id, targetId);
      assert.equal(found.active_plan, null);

      // PATCH /users/:user_id updates role and active
      const promoteRes = await fetch(`${app.baseUrl}/users/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({ role: 'admin', active: false }),
      });
      assert.equal(promoteRes.status, 200);
      const promoted = (await promoteRes.json()) as PublicUserDto;
      assert.equal(promoted.role, 'admin');
      assert.equal(promoted.active, false);

      // PATCH empty body -> 400
      const emptyPatchRes = await fetch(`${app.baseUrl}/users/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({}),
      });
      assert.equal(emptyPatchRes.status, 400);

      // PATCH unknown user -> 404
      const missingPatchRes = await fetch(`${app.baseUrl}/users/9999`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({ active: true }),
      });
      assert.equal(missingPatchRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('supports POST /users/:user_id/plan assignment, renewal extension, explicit expires_at, 404s, and course access check', async () => {
    const app = await createTestApp();
    try {
      const adminId = await seedUser(app, {
        email: 'admin@example.com',
        username: 'admin_root',
        role: 'admin',
      });
      const studentId = await seedUser(app, {
        email: 'student@example.com',
        username: 'student_user',
        role: 'student',
      });
      const planId = seedPlan(app, 'Full Access', 199.0);
      const courseId = seedCourseAndLinkToPlan(app, planId, 'ts-mastery');

      const adminAuth = authHeaderFor(adminId, 'admin', 'admin@example.com');

      // 404 when user does not exist
      const missingUserRes = await fetch(`${app.baseUrl}/users/9999/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({ plan_id: planId, payment_value: 199 }),
      });
      assert.equal(missingUserRes.status, 404);

      // 404 when plan does not exist
      const missingPlanRes = await fetch(`${app.baseUrl}/users/${studentId}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({ plan_id: 9999, payment_value: 199 }),
      });
      assert.equal(missingPlanRes.status, 404);

      // Assign initial plan with default duration_days = 30
      const assignRes = await fetch(`${app.baseUrl}/users/${studentId}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({ plan_id: planId, payment_value: 199 }),
      });
      assert.equal(assignRes.status, 201);
      const firstPlan = (await assignRes.json()) as UserPlanDto;
      assert.equal(firstPlan.user_id, studentId);
      assert.equal(firstPlan.plan_id, planId);
      assert.equal(firstPlan.plan_name, 'Full Access');
      assert.equal(firstPlan.payment_value, 199);
      assert.equal(firstPlan.expires_at, addSecondsSaoPauloIso(FIXED_NOW, 30 * 86_400));
      assert.match(firstPlan.expires_at, /-03:00$/);

      // Renew same plan by 15 days -> extends from current expires_at (30 + 15 = 45 days)
      const renewRes = await fetch(`${app.baseUrl}/users/${studentId}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({ plan_id: planId, payment_value: 99.5, duration_days: 15 }),
      });
      assert.equal(renewRes.status, 201);
      const renewedPlan = (await renewRes.json()) as UserPlanDto;
      assert.equal(renewedPlan.expires_at, addSecondsSaoPauloIso(FIXED_NOW, 45 * 86_400));

      // Assign with explicit expires_at ISO string -> normalized to America/Sao_Paulo
      const explicitIso = '2027-06-01T12:00:00Z';
      const explicitRes = await fetch(`${app.baseUrl}/users/${studentId}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': adminAuth },
        body: JSON.stringify({
          plan_id: planId,
          payment_value: 0,
          expires_at: explicitIso,
        }),
      });
      assert.equal(explicitRes.status, 201);
      const explicitPlan = (await explicitRes.json()) as UserPlanDto;
      assert.equal(explicitPlan.expires_at, '2027-06-01T09:00:00.000-03:00');

      // Verify hasActiveAccessToCourse on repository
      const db = openDatabase(app.dbPath);
      try {
        const plansRepo = createUserPlansRepository(db);
        assert.equal(
          plansRepo.hasActiveAccessToCourse(studentId, courseId, nowSaoPauloIso(FIXED_NOW)),
          true,
        );
        assert.equal(
          plansRepo.hasActiveAccessToCourse(studentId, 9999, nowSaoPauloIso(FIXED_NOW)),
          false,
        );
      } finally {
        db.close();
      }
    } finally {
      await app.close();
    }
  });
});
