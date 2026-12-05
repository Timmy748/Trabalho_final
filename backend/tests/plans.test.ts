import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { allMigrations } from '../migrations/index.ts';
import {
  createRequestListener,
  createRouter,
  type Middleware,
  type Router,
} from '../src/core/router/router.ts';
import { openDatabase } from '../src/infra/db/connection.ts';
import { runMigrations } from '../src/infra/db/migrator.ts';
import { createUnitOfWork } from '../src/infra/db/uow.ts';
import {
  createPlansRepository,
  registerPlansRoutes,
  type PlanDetailsDto,
  type PlanDto,
} from '../src/modules/plans/index.ts';
import { forbiddenError, unauthorizedError } from '../src/shared/errors.ts';

interface TestServer {
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
}

interface ErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly { readonly path: string; readonly code: string }[];
  };
}

interface AuthState {
  readonly auth?: {
    readonly userId: number;
    readonly role: 'student' | 'admin';
  };
}

const requireAuthMiddleware: Middleware = (ctx, next) => {
  const header = ctx.request.headers.authorization;
  if (header === 'Bearer admin-token') {
    return next({ auth: { userId: 1, role: 'admin' } });
  }
  if (header === 'Bearer student-token') {
    return next({ auth: { userId: 2, role: 'student' } });
  }
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw unauthorizedError('Authentication required');
};

const requireAdminMiddleware: Middleware = (ctx, next) => {
  const state = ctx.state as AuthState;
  if (state.auth === undefined) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw unauthorizedError('Authentication required');
  }
  if (state.auth.role !== 'admin') {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw forbiddenError('Admin role required');
  }
  return next();
};

const startTestServer = async (router: Router): Promise<TestServer> => {
  const server = http.createServer(createRequestListener(router));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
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

interface TestHarness {
  readonly baseUrl: string;
  readonly dbPath: string;
  readonly cleanup: () => Promise<void>;
}

const createTestHarness = async (): Promise<TestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-plans-test-'));
  const dbPath = join(tempDir, 'test.sqlite');
  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  let tick = 0;
  const fixedClock = (): string => {
    tick += 1;
    const sec = String(tick).padStart(2, '0');
    return `2026-06-01T10:00:${sec}.000-03:00`;
  };

  // Register an extra dummy repo to verify PlansUoW accepts a broader UoW registry.
  const withUoW = createUnitOfWork(dbPath, {
    plans: createPlansRepository,
    health: () => ({ ok: true }),
  });

  const router = registerPlansRoutes(createRouter(), {
    withUoW,
    requireAuth: requireAuthMiddleware,
    requireAdmin: requireAdminMiddleware,
    now: fixedClock,
  });

  const server = await startTestServer(router);

  return {
    baseUrl: server.baseUrl,
    dbPath,
    cleanup: async (): Promise<void> => {
      await server.close();
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
};

const seedCourses = (dbPath: string): readonly number[] => {
  const db = openDatabase(dbPath);
  try {
    const now = '2026-06-01T09:00:00.000-03:00';
    const stmt = db.prepare(
      `INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const c1 = stmt.run(
      'Node.js Fundamentals',
      'nodejs-fundamentals',
      'Core Node.js runtime course',
      '/assets/node.png',
      now,
      now,
    );
    const c2 = stmt.run(
      'SQLite Mastery',
      'sqlite-mastery',
      'Deep dive into SQLite',
      null,
      now,
      now,
    );
    return [Number(c1.lastInsertRowid), Number(c2.lastInsertRowid)];
  } finally {
    db.close();
  }
};

const seedUserAndUserPlan = (dbPath: string, planId: number): void => {
  const db = openDatabase(dbPath);
  try {
    const now = '2026-06-01T09:00:00.000-03:00';
    const userRes = db
      .prepare(
        `INSERT INTO users (email, username, password_hash, role, active, created_at, updated_at)
         VALUES (?, ?, ?, 'student', 1, ?, ?)`,
      )
      .run('student@example.com', 'student1', 'argon2id$hash', now, now);
    const userId = Number(userRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO user_plan (user_id, plan_id, payment_value, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(userId, planId, 49.9, now, '2027-06-01T09:00:00.000-03:00');
  } finally {
    db.close();
  }
};

describe('plans & plan_courses module (HTTP + SQLite)', () => {
  it('supports full CRUD lifecycle, public reads, and partial updates', async () => {
    const harness = await createTestHarness();
    try {
      // 1. Initially empty list (public)
      const emptyListRes = await fetch(`${harness.baseUrl}/plans`);
      assert.equal(emptyListRes.status, 200);
      assert.deepEqual(await emptyListRes.json(), []);

      // 2. Create two plans (admin)
      const createBasicRes = await fetch(`${harness.baseUrl}/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: '  Basic Plan  ', value: 49.9 }),
      });
      assert.equal(createBasicRes.status, 201);
      const basicPlan = (await createBasicRes.json()) as PlanDto;
      assert.equal(basicPlan.id, 1);
      assert.equal(basicPlan.name, 'Basic Plan');
      assert.equal(basicPlan.value, 49.9);
      assert.equal(basicPlan.createdAt, '2026-06-01T10:00:01.000-03:00');
      assert.equal(basicPlan.updatedAt, '2026-06-01T10:00:01.000-03:00');

      const createFreeRes = await fetch(`${harness.baseUrl}/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Free Tier', value: 0 }),
      });
      assert.equal(createFreeRes.status, 201);
      const freePlan = (await createFreeRes.json()) as PlanDto;
      assert.equal(freePlan.id, 2);
      assert.equal(freePlan.value, 0);

      // 3. List plans publicly
      const listRes = await fetch(`${harness.baseUrl}/plans`);
      assert.equal(listRes.status, 200);
      const listed = (await listRes.json()) as readonly PlanDto[];
      assert.equal(listed.length, 2);
      assert.deepEqual(
        listed.map((p) => p.name),
        ['Basic Plan', 'Free Tier'],
      );

      // 4. Get plan details publicly (with empty courses initially)
      const detailsRes = await fetch(`${harness.baseUrl}/plans/${basicPlan.id}`);
      assert.equal(detailsRes.status, 200);
      assert.deepEqual(await detailsRes.json(), {
        ...basicPlan,
        courses: [],
      });

      // 5. Partial update (name only, then value only)
      const patchNameRes = await fetch(`${harness.baseUrl}/plans/${basicPlan.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: '  Pro Plan  ' }),
      });
      assert.equal(patchNameRes.status, 200);
      const afterNamePatch = (await patchNameRes.json()) as PlanDto;
      assert.equal(afterNamePatch.name, 'Pro Plan');
      assert.equal(afterNamePatch.value, 49.9);
      assert.equal(afterNamePatch.createdAt, basicPlan.createdAt);
      assert.equal(afterNamePatch.updatedAt, '2026-06-01T10:00:03.000-03:00');

      const patchValueRes = await fetch(`${harness.baseUrl}/plans/${basicPlan.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ value: 99.5 }),
      });
      assert.equal(patchValueRes.status, 200);
      const afterValuePatch = (await patchValueRes.json()) as PlanDto;
      assert.equal(afterValuePatch.name, 'Pro Plan');
      assert.equal(afterValuePatch.value, 99.5);
      assert.equal(afterValuePatch.updatedAt, '2026-06-01T10:00:04.000-03:00');

      // 6. Delete unreferenced plan
      const deleteRes = await fetch(`${harness.baseUrl}/plans/${freePlan.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deleteRes.status, 204);

      const getDeletedRes = await fetch(`${harness.baseUrl}/plans/${freePlan.id}`);
      assert.equal(getDeletedRes.status, 404);
      const deletedErr = (await getDeletedRes.json()) as ErrorPayload;
      assert.equal(deletedErr.error.code, 'NOT_FOUND');
    } finally {
      await harness.cleanup();
    }
  });

  it('enforces admin authentication (401) and authorization (403) on all write routes', async () => {
    const harness = await createTestHarness();
    try {
      const protectedRequests: readonly {
        readonly method: string;
        readonly path: string;
        readonly body?: object;
      }[] = [
        { method: 'POST', path: '/plans', body: { name: 'Gold', value: 100 } },
        { method: 'PATCH', path: '/plans/1', body: { name: 'Silver' } },
        { method: 'DELETE', path: '/plans/1' },
        { method: 'POST', path: '/plans/1/courses', body: { course_ids: [1] } },
        { method: 'DELETE', path: '/plans/1/courses/1' },
      ];

      for (const reqSpec of protectedRequests) {
        const unauthRes = await fetch(`${harness.baseUrl}${reqSpec.path}`, {
          method: reqSpec.method,
          ...(reqSpec.body !== undefined
            ? {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(reqSpec.body),
              }
            : {}),
        });
        assert.equal(
          unauthRes.status,
          401,
          `Expected 401 for unauthenticated ${reqSpec.method} ${reqSpec.path}`,
        );

        const studentRes = await fetch(`${harness.baseUrl}${reqSpec.path}`, {
          method: reqSpec.method,
          headers: {
            Authorization: 'Bearer student-token',
            ...(reqSpec.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(reqSpec.body !== undefined ? { body: JSON.stringify(reqSpec.body) } : {}),
        });
        assert.equal(
          studentRes.status,
          403,
          `Expected 403 for student ${reqSpec.method} ${reqSpec.path}`,
        );
      }
    } finally {
      await harness.cleanup();
    }
  });

  it('links and unlinks courses idempotently and returns 404 for missing plan/course/link', async () => {
    const harness = await createTestHarness();
    try {
      const [course1Id, course2Id] = seedCourses(harness.dbPath);
      assert.ok(course1Id !== undefined && course2Id !== undefined);

      const createRes = await fetch(`${harness.baseUrl}/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Full Access', value: 199 }),
      });
      const plan = (await createRes.json()) as PlanDto;

      // Linking to non-existent plan -> 404
      const missingPlanLinkRes = await fetch(`${harness.baseUrl}/plans/999/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ course_ids: [course1Id] }),
      });
      assert.equal(missingPlanLinkRes.status, 404);

      // Linking with one valid and one missing course -> 404 and nothing linked
      const missingCourseLinkRes = await fetch(`${harness.baseUrl}/plans/${plan.id}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ course_ids: [course1Id, 9999] }),
      });
      assert.equal(missingCourseLinkRes.status, 404);

      const verifyNoneLinked = (await (
        await fetch(`${harness.baseUrl}/plans/${plan.id}`)
      ).json()) as PlanDetailsDto;
      assert.deepEqual(verifyNoneLinked.courses, []);

      // Link courses with duplicates in payload -> succeeds idempotently
      const linkRes = await fetch(`${harness.baseUrl}/plans/${plan.id}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ course_ids: [course1Id, course1Id, course2Id] }),
      });
      assert.equal(linkRes.status, 200);
      const linkedDetails = (await linkRes.json()) as PlanDetailsDto;
      assert.equal(linkedDetails.id, plan.id);
      assert.deepEqual(linkedDetails.courses, [
        {
          id: course1Id,
          name: 'Node.js Fundamentals',
          slug: 'nodejs-fundamentals',
          description: 'Core Node.js runtime course',
          thumbnailUrl: '/assets/node.png',
        },
        {
          id: course2Id,
          name: 'SQLite Mastery',
          slug: 'sqlite-mastery',
          description: 'Deep dive into SQLite',
          thumbnailUrl: null,
        },
      ]);

      // Repeat linking same courses -> still 200 (idempotent INSERT OR IGNORE)
      const repeatLinkRes = await fetch(`${harness.baseUrl}/plans/${plan.id}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ course_ids: [course2Id] }),
      });
      assert.equal(repeatLinkRes.status, 200);
      const repeatDetails = (await repeatLinkRes.json()) as PlanDetailsDto;
      assert.equal(repeatDetails.courses.length, 2);

      // GET /plans/:plan_id shows linked courses
      const getPlanRes = await fetch(`${harness.baseUrl}/plans/${plan.id}`);
      assert.equal(getPlanRes.status, 200);
      const fetchedDetails = (await getPlanRes.json()) as PlanDetailsDto;
      assert.equal(fetchedDetails.courses.length, 2);

      // Unlink course 1 -> 204
      const unlinkRes = await fetch(`${harness.baseUrl}/plans/${plan.id}/courses/${course1Id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(unlinkRes.status, 204);

      // Unlinking already-unlinked course -> 404
      const unlinkAgainRes = await fetch(
        `${harness.baseUrl}/plans/${plan.id}/courses/${course1Id}`,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer admin-token' },
        },
      );
      assert.equal(unlinkAgainRes.status, 404);

      // Unlinking from missing plan -> 404
      const unlinkMissingPlanRes = await fetch(
        `${harness.baseUrl}/plans/999/courses/${course2Id}`,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer admin-token' },
        },
      );
      assert.equal(unlinkMissingPlanRes.status, 404);

      // Remaining linked course is course 2
      const afterUnlinkDetails = (await (
        await fetch(`${harness.baseUrl}/plans/${plan.id}`)
      ).json()) as PlanDetailsDto;
      assert.deepEqual(
        afterUnlinkDetails.courses.map((c) => c.id),
        [course2Id],
      );

      // Deleting plan with linked courses cascades plan_courses cleanly
      const deletePlanRes = await fetch(`${harness.baseUrl}/plans/${plan.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deletePlanRes.status, 204);
    } finally {
      await harness.cleanup();
    }
  });

  it('returns 409 Conflict when deleting a plan referenced by user_plan', async () => {
    const harness = await createTestHarness();
    try {
      const [course1Id] = seedCourses(harness.dbPath);
      assert.ok(course1Id !== undefined);

      const createRes = await fetch(`${harness.baseUrl}/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Annual Plan', value: 499 }),
      });
      const plan = (await createRes.json()) as PlanDto;

      await fetch(`${harness.baseUrl}/plans/${plan.id}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ course_ids: [course1Id] }),
      });

      seedUserAndUserPlan(harness.dbPath, plan.id);

      const deleteInUseRes = await fetch(`${harness.baseUrl}/plans/${plan.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deleteInUseRes.status, 409);
      const conflictPayload = (await deleteInUseRes.json()) as ErrorPayload;
      assert.equal(conflictPayload.error.code, 'CONFLICT');

      // Plan and its course links remain intact after 409 rollback
      const stillThereRes = await fetch(`${harness.baseUrl}/plans/${plan.id}`);
      assert.equal(stillThereRes.status, 200);
      const stillThere = (await stillThereRes.json()) as PlanDetailsDto;
      assert.equal(stillThere.id, plan.id);
      assert.equal(stillThere.courses.length, 1);
    } finally {
      await harness.cleanup();
    }
  });

  it('validates route params and request bodies with 400 VALIDATION_ERROR and 404 on missing targets', async () => {
    const harness = await createTestHarness();
    try {
      // Invalid param IDs
      const badGetRes = await fetch(`${harness.baseUrl}/plans/abc`);
      assert.equal(badGetRes.status, 400);
      assert.equal(((await badGetRes.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');

      const zeroParamRes = await fetch(`${harness.baseUrl}/plans/0`);
      assert.equal(zeroParamRes.status, 400);

      const badCourseParamRes = await fetch(`${harness.baseUrl}/plans/1/courses/not-a-number`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(badCourseParamRes.status, 400);

      // Invalid create payloads
      const emptyNameRes = await fetch(`${harness.baseUrl}/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: '   ', value: 10 }),
      });
      assert.equal(emptyNameRes.status, 400);

      const negativeValueRes = await fetch(`${harness.baseUrl}/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Valid', value: -1 }),
      });
      assert.equal(negativeValueRes.status, 400);

      // Empty PATCH body rejected by refine
      const emptyPatchRes = await fetch(`${harness.baseUrl}/plans/1`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({}),
      });
      assert.equal(emptyPatchRes.status, 400);

      // PATCH / DELETE on non-existent plan -> 404
      const missingPatchRes = await fetch(`${harness.baseUrl}/plans/999`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Updated' }),
      });
      assert.equal(missingPatchRes.status, 404);

      const missingDeleteRes = await fetch(`${harness.baseUrl}/plans/999`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(missingDeleteRes.status, 404);

      // Empty course_ids array -> 400
      const emptyCoursesRes = await fetch(`${harness.baseUrl}/plans/1/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ course_ids: [] }),
      });
      assert.equal(emptyCoursesRes.status, 400);
    } finally {
      await harness.cleanup();
    }
  });
});
