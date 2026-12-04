import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allMigrations } from '../migrations/index.js';
import {
  createRequestListener,
  createRouter,
  type Middleware,
  type Router,
} from '../src/core/router/router.js';
import { openDatabase } from '../src/infra/db/connection.js';
import { runMigrations } from '../src/infra/db/migrator.js';
import { createUnitOfWork } from '../src/infra/db/uow.js';
import {
  createCategoriesRepository,
  registerCategoriesRoutes,
  type CategoriesListDto,
  type CategoryDto,
} from '../src/modules/categories/index.js';
import { forbiddenError, unauthorizedError } from '../src/shared/errors.js';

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

const setupTestApp = async (): Promise<TestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-categories-test-'));
  const dbPath = join(tempDir, 'test.sqlite');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  // Also verifies a multi-repo UoW registry is directly assignable to CategoriesUnitOfWork.
  const withUoW = createUnitOfWork(dbPath, {
    categories: createCategoriesRepository,
    health: () => ({ ok: true }),
  });

  const { requireAuth, requireAdmin } = createAuthMiddlewares();
  const router: Router = registerCategoriesRoutes(createRouter(), {
    withUoW,
    requireAuth,
    requireAdmin,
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

describe('categories module (HTTP + SQLite)', () => {
  it('supports full CRUD lifecycle: public GET /categories and admin POST/PATCH/DELETE', async () => {
    const app = await setupTestApp();
    try {
      // 1. Public list starts empty
      const initialListRes = await fetch(`${app.baseUrl}/categories`);
      assert.equal(initialListRes.status, 200);
      assert.deepEqual(await initialListRes.json(), { categories: [] });

      // 2. Admin creates categories (name is trimmed)
      const createRes1 = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: '  TypeScript  ' }),
      });
      assert.equal(createRes1.status, 201);
      const cat1 = (await createRes1.json()) as CategoryDto;
      assert.equal(cat1.id, 1);
      assert.equal(cat1.name, 'TypeScript');
      assert.match(cat1.createdAt, /-\d{2}:\d{2}$/);
      assert.equal(cat1.createdAt, cat1.updatedAt);

      const createRes2 = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Backend' }),
      });
      assert.equal(createRes2.status, 201);
      const cat2 = (await createRes2.json()) as CategoryDto;
      assert.equal(cat2.id, 2);
      assert.equal(cat2.name, 'Backend');

      // 3. Public GET lists both categories alphabetically
      const listRes = await fetch(`${app.baseUrl}/categories`);
      assert.equal(listRes.status, 200);
      const listPayload = (await listRes.json()) as CategoriesListDto;
      assert.equal(listPayload.categories.length, 2);
      assert.deepEqual(
        listPayload.categories.map((c) => c.name),
        ['Backend', 'TypeScript'],
      );

      // 4. Admin updates a category name
      const patchRes = await fetch(`${app.baseUrl}/categories/${cat1.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: '  TypeScript Avançado  ' }),
      });
      assert.equal(patchRes.status, 200);
      const updated = (await patchRes.json()) as CategoryDto;
      assert.equal(updated.id, cat1.id);
      assert.equal(updated.name, 'TypeScript Avançado');
      assert.equal(updated.createdAt, cat1.createdAt);

      // Updating with its own current name succeeds without self-conflict
      const selfPatchRes = await fetch(`${app.baseUrl}/categories/${cat1.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'TypeScript Avançado' }),
      });
      assert.equal(selfPatchRes.status, 200);

      // 5. Admin deletes a category
      const deleteRes = await fetch(`${app.baseUrl}/categories/${cat2.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deleteRes.status, 204);
      assert.equal(await deleteRes.text(), '');

      const afterDeleteRes = await fetch(`${app.baseUrl}/categories`);
      assert.equal(afterDeleteRes.status, 200);
      const afterDeletePayload = (await afterDeleteRes.json()) as CategoriesListDto;
      assert.equal(afterDeletePayload.categories.length, 1);
      const remainingCategory = afterDeletePayload.categories[0];
      assert.notEqual(remainingCategory, undefined);
      if (remainingCategory !== undefined) {
        assert.equal(remainingCategory.id, cat1.id);
        assert.equal(remainingCategory.name, 'TypeScript Avançado');
      }
    } finally {
      await app.close();
    }
  });

  it('returns 409 Conflict on duplicate category name during POST and PATCH', async () => {
    const app = await setupTestApp();
    try {
      const res1 = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Frontend' }),
      });
      assert.equal(res1.status, 201);

      const res2 = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'DevOps' }),
      });
      assert.equal(res2.status, 201);
      const devops = (await res2.json()) as CategoryDto;

      // Duplicate on POST
      const dupCreateRes = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: '  Frontend  ' }),
      });
      assert.equal(dupCreateRes.status, 409);
      const dupCreateJson = (await dupCreateRes.json()) as ErrorPayload;
      assert.equal(dupCreateJson.error.code, 'CONFLICT');

      // Duplicate on PATCH
      const dupPatchRes = await fetch(`${app.baseUrl}/categories/${devops.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Frontend' }),
      });
      assert.equal(dupPatchRes.status, 409);
      const dupPatchJson = (await dupPatchRes.json()) as ErrorPayload;
      assert.equal(dupPatchJson.error.code, 'CONFLICT');

      // Verify existing data remained intact
      const listRes = await fetch(`${app.baseUrl}/categories`);
      const listJson = (await listRes.json()) as CategoriesListDto;
      assert.deepEqual(
        listJson.categories.map((c) => c.name),
        ['DevOps', 'Frontend'],
      );
    } finally {
      await app.close();
    }
  });

  it('returns 404 Not Found on PATCH and DELETE for non-existent category ID', async () => {
    const app = await setupTestApp();
    try {
      const patchRes = await fetch(`${app.baseUrl}/categories/999`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Ghost' }),
      });
      assert.equal(patchRes.status, 404);
      const patchJson = (await patchRes.json()) as ErrorPayload;
      assert.equal(patchJson.error.code, 'NOT_FOUND');

      const deleteRes = await fetch(`${app.baseUrl}/categories/999`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deleteRes.status, 404);
      const deleteJson = (await deleteRes.json()) as ErrorPayload;
      assert.equal(deleteJson.error.code, 'NOT_FOUND');
    } finally {
      await app.close();
    }
  });

  it('enforces admin authorization (401 unauthenticated, 403 non-admin) on mutating routes', async () => {
    const app = await setupTestApp();
    try {
      // Create a category first as admin so PATCH/DELETE target an existing resource
      const seedRes = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Data' }),
      });
      assert.equal(seedRes.status, 201);
      const seeded = (await seedRes.json()) as CategoryDto;

      // 401 when unauthenticated
      const unauthPost = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'AI' }),
      });
      assert.equal(unauthPost.status, 401);
      assert.equal(((await unauthPost.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');

      const unauthPatch = await fetch(`${app.baseUrl}/categories/${seeded.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'AI' }),
      });
      assert.equal(unauthPatch.status, 401);
      assert.equal(((await unauthPatch.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');

      const unauthDelete = await fetch(`${app.baseUrl}/categories/${seeded.id}`, {
        method: 'DELETE',
      });
      assert.equal(unauthDelete.status, 401);
      assert.equal(((await unauthDelete.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');

      // 403 when authenticated as student (non-admin)
      const forbiddenPost = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ name: 'AI' }),
      });
      assert.equal(forbiddenPost.status, 403);
      assert.equal(((await forbiddenPost.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      const forbiddenPatch = await fetch(`${app.baseUrl}/categories/${seeded.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ name: 'AI' }),
      });
      assert.equal(forbiddenPatch.status, 403);
      assert.equal(((await forbiddenPatch.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      const forbiddenDelete = await fetch(`${app.baseUrl}/categories/${seeded.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer student-token' },
      });
      assert.equal(forbiddenDelete.status, 403);
      assert.equal(((await forbiddenDelete.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      // Public GET remains accessible without auth and category was untouched
      const listRes = await fetch(`${app.baseUrl}/categories`);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as CategoriesListDto;
      assert.deepEqual(
        listJson.categories.map((c) => c.name),
        ['Data'],
      );
    } finally {
      await app.close();
    }
  });

  it('validates category_id param and name body constraints (400 VALIDATION_ERROR)', async () => {
    const app = await setupTestApp();
    try {
      const emptyNameRes = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: '   ' }),
      });
      assert.equal(emptyNameRes.status, 400);
      assert.equal(((await emptyNameRes.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');

      const tooLongNameRes = await fetch(`${app.baseUrl}/categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'x'.repeat(121) }),
      });
      assert.equal(tooLongNameRes.status, 400);
      assert.equal(((await tooLongNameRes.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');

      const badParamPatchRes = await fetch(`${app.baseUrl}/categories/0`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ name: 'Valid' }),
      });
      assert.equal(badParamPatchRes.status, 400);
      assert.equal(
        ((await badParamPatchRes.json()) as ErrorPayload).error.code,
        'VALIDATION_ERROR',
      );

      const badParamDeleteRes = await fetch(`${app.baseUrl}/categories/abc`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(badParamDeleteRes.status, 400);
      assert.equal(
        ((await badParamDeleteRes.json()) as ErrorPayload).error.code,
        'VALIDATION_ERROR',
      );
    } finally {
      await app.close();
    }
  });

  it('supports findExistingIds and replaceCourseCategories repository helpers and cascades on delete', async () => {
    const app = await setupTestApp();
    try {
      const withUoW = createUnitOfWork(app.dbPath, {
        categories: createCategoriesRepository,
      });

      // Create 3 categories via HTTP
      const createCat = async (name: string): Promise<CategoryDto> => {
        const res = await fetch(`${app.baseUrl}/categories`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify({ name }),
        });
        assert.equal(res.status, 201);
        return (await res.json()) as CategoryDto;
      };

      const cat1 = await createCat('Node.js');
      const cat2 = await createCat('SQLite');
      const cat3 = await createCat('HLS');

      // Seed a course directly for categories_courses FK testing
      const db = openDatabase(app.dbPath);
      const courseId = ((): number => {
        try {
          const info = db
            .prepare(
              'INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            )
            .run(
              'Course 1',
              'course-1',
              'Desc',
              null,
              '2026-01-01T00:00:00.000-03:00',
              '2026-01-01T00:00:00.000-03:00',
            );
          return Number(info.lastInsertRowid);
        } finally {
          db.close();
        }
      })();

      await withUoW({ categories: true }, (repos) => {
        assert.deepEqual(repos.categories.findExistingIds([]), []);
        assert.deepEqual(
          repos.categories.findExistingIds([cat3.id, cat1.id, cat1.id, 9999]),
          [cat1.id, cat3.id],
        );

        repos.categories.replaceCourseCategories(courseId, [cat1.id, cat2.id, cat1.id]);
      });

      const readLinkedIds = (): readonly number[] => {
        const verifyDb = openDatabase(app.dbPath);
        try {
          return verifyDb
            .prepare(
              'SELECT category_id FROM categories_courses WHERE course_id = ? ORDER BY category_id ASC',
            )
            .all(courseId)
            .map((row) => Number(row.category_id));
        } finally {
          verifyDb.close();
        }
      };

      assert.deepEqual(readLinkedIds(), [cat1.id, cat2.id]);

      // Replace links with [cat2.id, cat3.id]
      await withUoW({ categories: true }, (repos) => {
        repos.categories.replaceCourseCategories(courseId, [cat2.id, cat3.id]);
      });
      assert.deepEqual(readLinkedIds(), [cat2.id, cat3.id]);

      // Deleting cat2 via HTTP cascades to categories_courses
      const delRes = await fetch(`${app.baseUrl}/categories/${cat2.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(delRes.status, 204);
      assert.deepEqual(readLinkedIds(), [cat3.id]);

      // Replacing with empty array clears links
      await withUoW({ categories: true }, (repos) => {
        repos.categories.replaceCourseCategories(courseId, []);
      });
      assert.deepEqual(readLinkedIds(), []);
    } finally {
      await app.close();
    }
  });
});
