import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
  createModulesRepository,
  registerModulesRoutes,
  type ModuleDto,
  type ModulesListDto,
} from '../src/modules/modules/index.ts';
import { forbiddenError, unauthorizedError } from '../src/shared/errors.ts';

interface TestAuthState {
  readonly auth: {
    readonly userId: number;
    readonly role: 'admin' | 'student';
  };
}

interface ErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly { readonly path: string; readonly code: string }[];
  };
}

interface TestHarness {
  readonly baseUrl: string;
  readonly dbPath: string;
  readonly close: () => Promise<void>;
}

const createAuthMiddlewares = (): {
  readonly requireAuth: Middleware;
  readonly requireAdmin: Middleware<TestAuthState>;
} => {
  const requireAuth: Middleware = (ctx, next) => {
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

  const requireAdmin: Middleware<TestAuthState> = (ctx, next) => {
    if (ctx.state.auth.role !== 'admin') {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw forbiddenError('Admin access required');
    }
    return next();
  };

  return { requireAuth, requireAdmin };
};

const seedCourse = (dbPath: string, name: string, slug: string): number => {
  const db = openDatabase(dbPath);
  try {
    const now = '2026-01-01T10:00:00.000-03:00';
    const row = db
      .prepare(
        `INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?)
         RETURNING id`,
      )
      .get(name, slug, `${name} description`, now, now);
    assert.ok(row !== undefined);
    return Number(row.id);
  } finally {
    db.close();
  }
};

const setupTestApp = async (nowSequence?: readonly string[]): Promise<TestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-modules-test-'));
  const dbPath = join(tempDir, 'test.sqlite');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  let tick = 0;
  const now =
    nowSequence !== undefined
      ? (): string => {
          const idx = Math.min(tick, nowSequence.length - 1);
          tick += 1;
          return nowSequence[idx] ?? '2026-01-01T10:00:00.000-03:00';
        }
      : undefined;

  const withUoW = createUnitOfWork(dbPath, {
    modules: createModulesRepository,
    health: () => ({ ok: true }),
  });

  const { requireAuth, requireAdmin } = createAuthMiddlewares();
  const router: Router = registerModulesRoutes(createRouter(), {
    withUoW,
    requireAuth,
    requireAdmin,
    ...(now !== undefined ? { now } : {}),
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

describe('modules module (HTTP + SQLite)', () => {
  it('supports full CRUD lifecycle and auto-increment ordering', async () => {
    const app = await setupTestApp([
      '2026-01-01T10:00:00.000-03:00',
      '2026-01-01T10:01:00.000-03:00',
      '2026-01-01T10:02:00.000-03:00',
      '2026-01-01T10:03:00.000-03:00',
      '2026-01-01T10:04:00.000-03:00',
    ]);
    try {
      const courseId = seedCourse(app.dbPath, 'TypeScript Mastery', 'ts-mastery');

      // 1. Authenticated list starts empty
      const initialListRes = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        headers: { Authorization: 'Bearer student-token' },
      });
      assert.equal(initialListRes.status, 200);
      assert.deepEqual(await initialListRes.json(), { modules: [] });

      // 2. Create first module without order -> auto-increments to 1
      const createRes1 = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: '  Introduction  ' }),
      });
      assert.equal(createRes1.status, 201);
      const mod1 = (await createRes1.json()) as ModuleDto;
      assert.equal(mod1.id, 1);
      assert.equal(mod1.courseId, courseId);
      assert.equal(mod1.title, 'Introduction');
      assert.equal(mod1.order, 1);
      assert.equal(mod1.createdAt, '2026-01-01T10:00:00.000-03:00');
      assert.equal(mod1.updatedAt, mod1.createdAt);

      // 3. Create second module without order -> auto-increments to 2
      const createRes2 = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Type System' }),
      });
      assert.equal(createRes2.status, 201);
      const mod2 = (await createRes2.json()) as ModuleDto;
      assert.equal(mod2.order, 2);

      // 4. Create third module with explicit order = 5
      const createRes3 = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Advanced Generics', order: 5 }),
      });
      assert.equal(createRes3.status, 201);
      const mod3 = (await createRes3.json()) as ModuleDto;
      assert.equal(mod3.order, 5);

      // 5. Create fourth module without order -> max(order) + 1 = 6
      const createRes4 = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Testing' }),
      });
      assert.equal(createRes4.status, 201);
      const mod4 = (await createRes4.json()) as ModuleDto;
      assert.equal(mod4.order, 6);

      // 6. Update module title
      const updateRes = await fetch(`${app.baseUrl}/modules/${mod2.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: '  Advanced Type System  ' }),
      });
      assert.equal(updateRes.status, 200);
      const updatedMod2 = (await updateRes.json()) as ModuleDto;
      assert.equal(updatedMod2.id, mod2.id);
      assert.equal(updatedMod2.title, 'Advanced Type System');
      assert.equal(updatedMod2.order, 2);
      assert.equal(updatedMod2.createdAt, mod2.createdAt);
      assert.equal(updatedMod2.updatedAt, '2026-01-01T10:04:00.000-03:00');

      // 7. Delete module 3
      const deleteRes = await fetch(`${app.baseUrl}/modules/${mod3.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deleteRes.status, 204);

      // 8. List remaining modules ordered by "order" ASC, id ASC
      const listRes = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(listRes.status, 200);
      const listBody = (await listRes.json()) as ModulesListDto;
      assert.deepEqual(
        listBody.modules.map((m) => ({ id: m.id, title: m.title, order: m.order })),
        [
          { id: mod1.id, title: 'Introduction', order: 1 },
          { id: mod2.id, title: 'Advanced Type System', order: 2 },
          { id: mod4.id, title: 'Testing', order: 6 },
        ],
      );
    } finally {
      await app.close();
    }
  });

  it('supports explicit order 0 and orders ties by id ASC', async () => {
    const app = await setupTestApp();
    try {
      const courseId = seedCourse(app.dbPath, 'Node Internals', 'node-internals');

      const res1 = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Module Zero', order: 0 }),
      });
      assert.equal(res1.status, 201);
      const mod1 = (await res1.json()) as ModuleDto;
      assert.equal(mod1.order, 0);

      // Next omitted order should be max(0) + 1 = 1
      const res2 = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Module One' }),
      });
      assert.equal(res2.status, 201);
      const mod2 = (await res2.json()) as ModuleDto;
      assert.equal(mod2.order, 1);

      // Duplicate explicit order = 1 should tie-break by id ASC
      const res3 = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Module One B', order: 1 }),
      });
      assert.equal(res3.status, 201);
      const mod3 = (await res3.json()) as ModuleDto;

      const listRes = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(listRes.status, 200);
      const listBody = (await listRes.json()) as ModulesListDto;
      assert.deepEqual(
        listBody.modules.map((m) => m.id),
        [mod1.id, mod2.id, mod3.id],
      );
    } finally {
      await app.close();
    }
  });

  it('reorders modules sequentially in batch and validates duplicate, foreign, missing, and partial IDs', async () => {
    const app = await setupTestApp();
    try {
      const courseA = seedCourse(app.dbPath, 'Course A', 'course-a');
      const courseB = seedCourse(app.dbPath, 'Course B', 'course-b');

      const createModule = async (courseId: number, title: string): Promise<ModuleDto> => {
        const res = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify({ title }),
        });
        assert.equal(res.status, 201);
        return (await res.json()) as ModuleDto;
      };

      const a1 = await createModule(courseA, 'A1');
      const a2 = await createModule(courseA, 'A2');
      const a3 = await createModule(courseA, 'A3');
      const b1 = await createModule(courseB, 'B1');

      // 1. Valid reorder: [a3, a1, a2] -> orders become 1, 2, 3
      const reorderRes = await fetch(`${app.baseUrl}/courses/${courseA}/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_ids: [a3.id, a1.id, a2.id] }),
      });
      assert.equal(reorderRes.status, 200);
      const reorderBody = (await reorderRes.json()) as ModulesListDto;
      assert.deepEqual(
        reorderBody.modules.map((m) => ({ id: m.id, order: m.order })),
        [
          { id: a3.id, order: 1 },
          { id: a1.id, order: 2 },
          { id: a2.id, order: 3 },
        ],
      );

      // 2. Reject duplicate module IDs
      const dupRes = await fetch(`${app.baseUrl}/courses/${courseA}/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_ids: [a1.id, a1.id, a2.id] }),
      });
      assert.equal(dupRes.status, 400);
      const dupErr = (await dupRes.json()) as ErrorPayload;
      assert.equal(dupErr.error.code, 'BAD_REQUEST');

      // 3. Reject foreign module ID belonging to Course B
      const foreignRes = await fetch(`${app.baseUrl}/courses/${courseA}/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_ids: [a1.id, a2.id, b1.id] }),
      });
      assert.equal(foreignRes.status, 400);
      const foreignErr = (await foreignRes.json()) as ErrorPayload;
      assert.equal(foreignErr.error.code, 'BAD_REQUEST');

      // 4. Reject non-existent module ID
      const nonexistentRes = await fetch(`${app.baseUrl}/courses/${courseA}/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_ids: [a1.id, a2.id, 9999] }),
      });
      assert.equal(nonexistentRes.status, 400);

      // 5. Reject partial list omitting a module of Course A
      const partialRes = await fetch(`${app.baseUrl}/courses/${courseA}/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_ids: [a1.id, a2.id] }),
      });
      assert.equal(partialRes.status, 400);

      // 6. Reject empty array via schema validation
      const emptyRes = await fetch(`${app.baseUrl}/courses/${courseA}/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_ids: [] }),
      });
      assert.equal(emptyRes.status, 400);
      const emptyErr = (await emptyRes.json()) as ErrorPayload;
      assert.equal(emptyErr.error.code, 'VALIDATION_ERROR');

      // Verify persisted order in Course A remained [a3, a1, a2]
      const listRes = await fetch(`${app.baseUrl}/courses/${courseA}/modules`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(listRes.status, 200);
      const listBody = (await listRes.json()) as ModulesListDto;
      assert.deepEqual(
        listBody.modules.map((m) => ({ id: m.id, order: m.order })),
        [
          { id: a3.id, order: 1 },
          { id: a1.id, order: 2 },
          { id: a2.id, order: 3 },
        ],
      );
    } finally {
      await app.close();
    }
  });

  it('returns 404 when course or module does not exist', async () => {
    const app = await setupTestApp();
    try {
      const listRes = await fetch(`${app.baseUrl}/courses/999/modules`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(listRes.status, 404);

      const createRes = await fetch(`${app.baseUrl}/courses/999/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Orphan Module' }),
      });
      assert.equal(createRes.status, 404);

      const reorderRes = await fetch(`${app.baseUrl}/courses/999/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_ids: [1] }),
      });
      assert.equal(reorderRes.status, 404);

      const updateRes = await fetch(`${app.baseUrl}/modules/999`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Missing' }),
      });
      assert.equal(updateRes.status, 404);

      const deleteRes = await fetch(`${app.baseUrl}/modules/999`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deleteRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('enforces 401/403 authorization and validates request params and bodies', async () => {
    const app = await setupTestApp();
    try {
      const courseId = seedCourse(app.dbPath, 'Security Course', 'security-course');

      // 1. Unauthenticated requests -> 401 on all 5 routes
      const unauthGet = await fetch(`${app.baseUrl}/courses/${courseId}/modules`);
      assert.equal(unauthGet.status, 401);

      const unauthPost = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test' }),
      });
      assert.equal(unauthPost.status, 401);

      const unauthPatch = await fetch(`${app.baseUrl}/modules/1`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test' }),
      });
      assert.equal(unauthPatch.status, 401);

      const unauthReorder = await fetch(`${app.baseUrl}/courses/${courseId}/modules/reorder`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module_ids: [1] }),
      });
      assert.equal(unauthReorder.status, 401);

      const unauthDelete = await fetch(`${app.baseUrl}/modules/1`, {
        method: 'DELETE',
      });
      assert.equal(unauthDelete.status, 401);

      // 2. Student token -> 200 on GET, 403 on write routes
      const studentGet = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        headers: { Authorization: 'Bearer student-token' },
      });
      assert.equal(studentGet.status, 200);

      const studentPost = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ title: 'Blocked' }),
      });
      assert.equal(studentPost.status, 403);

      const studentPatch = await fetch(`${app.baseUrl}/modules/1`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ title: 'Blocked' }),
      });
      assert.equal(studentPatch.status, 403);

      const studentReorder = await fetch(`${app.baseUrl}/courses/${courseId}/modules/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ module_ids: [1] }),
      });
      assert.equal(studentReorder.status, 403);

      const studentDelete = await fetch(`${app.baseUrl}/modules/1`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer student-token' },
      });
      assert.equal(studentDelete.status, 403);

      // 3. Schema validation errors -> 400
      const invalidCourseParam = await fetch(`${app.baseUrl}/courses/abc/modules`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(invalidCourseParam.status, 400);

      const invalidModuleParam = await fetch(`${app.baseUrl}/modules/0`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(invalidModuleParam.status, 400);

      const emptyTitleRes = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: '   ' }),
      });
      assert.equal(emptyTitleRes.status, 400);

      const negativeOrderRes = await fetch(`${app.baseUrl}/courses/${courseId}/modules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Valid', order: -1 }),
      });
      assert.equal(negativeOrderRes.status, 400);
    } finally {
      await app.close();
    }
  });
});
