import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { allMigrations } from '../migrations/index.ts';
import { createStorageAdapter, type StorageAdapter } from '../src/adapters/storage.ts';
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
  createLessonsRepository,
  registerLessonsCrudRoutes,
  type BulkPublishLessonsResultDto,
  type LessonDto,
  type ReorderLessonsResultDto,
} from '../src/modules/lessons/index.ts';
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
  readonly storage: StorageAdapter;
  readonly seedCourseAndModules: () => {
    readonly courseId: number;
    readonly module1Id: number;
    readonly module2Id: number;
  };
  readonly setVideoState: (
    lessonId: number,
    videoStatus: 'pending' | 'processing' | 'ready' | 'failed' | null,
    videoDuration?: number | null,
  ) => void;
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
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-lessons-test-'));
  const dbPath = join(tempDir, 'test.sqlite');
  const storagePath = join(tempDir, 'storage');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  const storage = createStorageAdapter(storagePath);
  await storage.ensureDirectories();

  const withUoW = createUnitOfWork(dbPath, {
    lessons: createLessonsRepository,
    health: () => ({ ok: true }),
  });

  const { requireAuth, requireAdmin } = createAuthMiddlewares();
  const router: Router = registerLessonsCrudRoutes(createRouter(), {
    withUoW,
    storage,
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

  const seedCourseAndModules = (): {
    readonly courseId: number;
    readonly module1Id: number;
    readonly module2Id: number;
  } => {
    const seedDb = openDatabase(dbPath);
    try {
      const now = '2026-01-01T10:00:00.000-03:00';
      const courseInfo = seedDb
        .prepare(
          'INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run('Node.js Course', `course-${Date.now()}-${Math.random()}`, 'Course desc', null, now, now);
      const courseId = Number(courseInfo.lastInsertRowid);

      const mod1Info = seedDb
        .prepare(
          'INSERT INTO modules (course_id, title, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(courseId, 'Module 1', 1, now, now);
      const mod2Info = seedDb
        .prepare(
          'INSERT INTO modules (course_id, title, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(courseId, 'Module 2', 2, now, now);

      return {
        courseId,
        module1Id: Number(mod1Info.lastInsertRowid),
        module2Id: Number(mod2Info.lastInsertRowid),
      };
    } finally {
      seedDb.close();
    }
  };

  const setVideoState = (
    lessonId: number,
    videoStatus: 'pending' | 'processing' | 'ready' | 'failed' | null,
    videoDuration: number | null = null,
  ): void => {
    const patchDb = openDatabase(dbPath);
    try {
      patchDb
        .prepare('UPDATE lessons SET video_status = ?, video_duration = ? WHERE id = ?')
        .run(videoStatus, videoDuration, lessonId);
    } finally {
      patchDb.close();
    }
  };

  return {
    baseUrl,
    dbPath,
    storage,
    seedCourseAndModules,
    setVideoState,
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

describe('lessons module - Stage 1 CRUD, content blocks, reorder & bulk publish (HTTP + SQLite)', () => {
  it('creates lessons with content_blocks, admin-provided reading_duration, defaults and auto-incremented order', async () => {
    const app = await setupTestApp();
    try {
      const { module1Id } = app.seedCourseAndModules();

      const blocks = [
        {
          title: 'Introdução',
          body: 'Texto longo da aula com bastante conteúdo...',
          cite: 'Documentação Oficial',
          image: 'https://cdn.example.com/intro.png',
        },
        {
          title: 'Resumo',
          body: 'Sem citação ou imagem',
          cite: null,
          image: null,
        },
      ];

      const createRes1 = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: '  Aula 1: Fundamentos  ',
          slug: 'aula-1-fundamentos',
          description: 'Descrição da aula 1',
          difficulty: 'beginner',
          content_blocks: blocks,
          reading_duration: 420,
          is_free: true,
          published: false,
        }),
      });
      assert.equal(createRes1.status, 201);
      const lesson1 = (await createRes1.json()) as LessonDto;
      assert.equal(lesson1.id, 1);
      assert.equal(lesson1.moduleId, module1Id);
      assert.equal(lesson1.title, 'Aula 1: Fundamentos');
      assert.equal(lesson1.slug, 'aula-1-fundamentos');
      assert.equal(lesson1.difficulty, 'beginner');
      assert.equal(lesson1.videoStatus, null);
      assert.equal(lesson1.videoDuration, null);
      assert.deepEqual(lesson1.contentBlocks, blocks);
      assert.equal(lesson1.readingDuration, 420);
      assert.equal(lesson1.isFree, true);
      assert.equal(lesson1.published, false);
      assert.equal(lesson1.order, 1);
      assert.match(lesson1.createdAt, /-\d{2}:\d{2}$/);

      // Second lesson omits optional defaults and order -> gets defaults + order = 2
      const createRes2 = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: 'Aula 2: Avançado',
          slug: 'aula-2-avancado',
          description: 'Descrição da aula 2',
          difficulty: 'advanced',
        }),
      });
      assert.equal(createRes2.status, 201);
      const lesson2 = (await createRes2.json()) as LessonDto;
      assert.equal(lesson2.order, 2);
      assert.deepEqual(lesson2.contentBlocks, []);
      assert.equal(lesson2.readingDuration, 0);
      assert.equal(lesson2.isFree, false);
      assert.equal(lesson2.published, false);

      // Duplicate slug returns 409 Conflict
      const dupSlugRes = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: 'Duplicada',
          slug: 'aula-1-fundamentos',
          description: 'Desc',
          difficulty: 'beginner',
        }),
      });
      assert.equal(dupSlugRes.status, 409);
      assert.equal(((await dupSlugRes.json()) as ErrorPayload).error.code, 'CONFLICT');

      // Missing module returns 404 Not Found
      const missingModuleRes = await fetch(`${app.baseUrl}/modules/9999/lessons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: 'Órfã',
          slug: 'orfa',
          description: 'Desc',
          difficulty: 'beginner',
        }),
      });
      assert.equal(missingModuleRes.status, 404);
      assert.equal(((await missingModuleRes.json()) as ErrorPayload).error.code, 'NOT_FOUND');
    } finally {
      await app.close();
    }
  });

  it('validates content_blocks schema, reading_duration, and slug constraints with 400 VALIDATION_ERROR', async () => {
    const app = await setupTestApp();
    try {
      const { module1Id } = app.seedCourseAndModules();

      const invalidPayloads: readonly Record<string, unknown>[] = [
        // Missing body in content block
        {
          title: 'Invalid Block 1',
          slug: 'invalid-block-1',
          description: 'Desc',
          difficulty: 'beginner',
          content_blocks: [{ title: 'Only title' }],
        },
        // Non-string cite in content block
        {
          title: 'Invalid Block 2',
          slug: 'invalid-block-2',
          description: 'Desc',
          difficulty: 'beginner',
          content_blocks: [{ title: 'T', body: 'B', cite: 123 }],
        },
        // Unknown key inside content block
        {
          title: 'Invalid Block 3',
          slug: 'invalid-block-3',
          description: 'Desc',
          difficulty: 'beginner',
          content_blocks: [{ title: 'T', body: 'B', extra: 'nope' }],
        },
        // Negative reading_duration
        {
          title: 'Invalid Duration',
          slug: 'invalid-duration',
          description: 'Desc',
          difficulty: 'beginner',
          reading_duration: -10,
        },
        // Invalid slug
        {
          title: 'Invalid Slug',
          slug: 'Invalid Slug With Spaces',
          description: 'Desc',
          difficulty: 'beginner',
        },
      ];

      for (const payload of invalidPayloads) {
        const res = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 400);
        const body = (await res.json()) as ErrorPayload;
        assert.equal(body.error.code, 'VALIDATION_ERROR');
      }
    } finally {
      await app.close();
    }
  });

  it('updates lessons via PATCH /lessons/:lesson_id and guards against publishing processing/failed videos', async () => {
    const app = await setupTestApp();
    try {
      const { module1Id, module2Id } = app.seedCourseAndModules();

      const createRes = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: 'Lesson A',
          slug: 'lesson-a',
          description: 'Original',
          difficulty: 'beginner',
          reading_duration: 60,
        }),
      });
      assert.equal(createRes.status, 201);
      const lessonA = (await createRes.json()) as LessonDto;

      // Update content_blocks, reading_duration, is_free, module_id
      const patchRes = await fetch(`${app.baseUrl}/lessons/${lessonA.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: 'Lesson A Updated',
          content_blocks: [{ title: 'Step 1', body: 'Content', cite: 'Ref' }],
          reading_duration: 185,
          is_free: true,
          module_id: module2Id,
        }),
      });
      assert.equal(patchRes.status, 200);
      const updated = (await patchRes.json()) as LessonDto;
      assert.equal(updated.title, 'Lesson A Updated');
      assert.equal(updated.moduleId, module2Id);
      assert.equal(updated.readingDuration, 185);
      assert.equal(updated.isFree, true);
      assert.deepEqual(updated.contentBlocks, [{ title: 'Step 1', body: 'Content', cite: 'Ref' }]);

      // Setting video_status = 'processing' blocks publishing with 409 Conflict
      app.setVideoState(lessonA.id, 'processing');
      const processingPublishRes = await fetch(`${app.baseUrl}/lessons/${lessonA.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(processingPublishRes.status, 409);
      assert.equal(((await processingPublishRes.json()) as ErrorPayload).error.code, 'CONFLICT');

      // Setting video_status = 'failed' also blocks publishing with 409 Conflict
      app.setVideoState(lessonA.id, 'failed');
      const failedPublishRes = await fetch(`${app.baseUrl}/lessons/${lessonA.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(failedPublishRes.status, 409);

      // Setting video_status = 'ready' allows publishing
      app.setVideoState(lessonA.id, 'ready', 120);
      const readyPublishRes = await fetch(`${app.baseUrl}/lessons/${lessonA.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(readyPublishRes.status, 200);
      const publishedLesson = (await readyPublishRes.json()) as LessonDto;
      assert.equal(publishedLesson.published, true);
      assert.equal(publishedLesson.videoStatus, 'ready');
      assert.equal(publishedLesson.videoDuration, 120);

      // Non-existent lesson or non-existent target module returns 404
      const missingLessonRes = await fetch(`${app.baseUrl}/lessons/9999`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ title: 'Ghost' }),
      });
      assert.equal(missingLessonRes.status, 404);

      const missingTargetModRes = await fetch(`${app.baseUrl}/lessons/${lessonA.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ module_id: 9999 }),
      });
      assert.equal(missingTargetModRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('prioritizes static PATCH /lessons/bulk-publish over /lessons/:lesson_id and refuses entire batch on processing/failed video', async () => {
    const app = await setupTestApp();
    try {
      const { module1Id } = app.seedCourseAndModules();

      const createLesson = async (slug: string): Promise<LessonDto> => {
        const res = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify({
            title: `Title ${slug}`,
            slug,
            description: 'Desc',
            difficulty: 'intermediate',
          }),
        });
        assert.equal(res.status, 201);
        return (await res.json()) as LessonDto;
      };

      const l1 = await createLesson('bulk-1');
      const l2 = await createLesson('bulk-2');
      const l3 = await createLesson('bulk-3');

      app.setVideoState(l1.id, 'ready', 90);
      app.setVideoState(l2.id, 'processing');
      // l3 has video_status = null (text-only)

      // Attempt bulk-publish including l2 ('processing') -> must return 409 and update 0 rows
      const refusedRes = await fetch(`${app.baseUrl}/lessons/bulk-publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          lesson_ids: [l1.id, l2.id, l3.id],
          published: true,
        }),
      });
      assert.equal(refusedRes.status, 409);
      assert.equal(((await refusedRes.json()) as ErrorPayload).error.code, 'CONFLICT');

      // Verify 0 rows were updated in SQLite
      const verifyDb = openDatabase(app.dbPath);
      try {
        const publishedRows = verifyDb
          .prepare('SELECT id, published FROM lessons WHERE id IN (?, ?, ?) ORDER BY id ASC')
          .all(l1.id, l2.id, l3.id);
        assert.deepEqual(
          publishedRows.map((r) => Number(r.published)),
          [0, 0, 0],
        );
      } finally {
        verifyDb.close();
      }

      // Now mark l2 as 'failed' -> still refused atomically
      app.setVideoState(l2.id, 'failed');
      const refusedFailedRes = await fetch(`${app.baseUrl}/lessons/bulk-publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          lesson_ids: [l1.id, l2.id],
          published: true,
        }),
      });
      assert.equal(refusedFailedRes.status, 409);

      // Publishing only eligible lessons (l1 'ready', l3 null) succeeds
      const publishOkRes = await fetch(`${app.baseUrl}/lessons/bulk-publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          lesson_ids: [l1.id, l3.id],
          published: true,
        }),
      });
      assert.equal(publishOkRes.status, 200);
      const publishBody = (await publishOkRes.json()) as BulkPublishLessonsResultDto;
      assert.equal(publishBody.published, true);
      assert.equal(publishBody.updatedCount, 2);
      assert.deepEqual(
        publishBody.lessons.map((l) => l.published),
        [true, true],
      );

      // Unpublishing batch works even when l2 is 'failed'
      const unpublishRes = await fetch(`${app.baseUrl}/lessons/bulk-publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          lesson_ids: [l1.id, l2.id, l3.id],
          published: false,
        }),
      });
      assert.equal(unpublishRes.status, 200);
      const unpublishBody = (await unpublishRes.json()) as BulkPublishLessonsResultDto;
      assert.equal(unpublishBody.published, false);
      assert.equal(unpublishBody.updatedCount, 3);

      // Non-existent lesson ID in batch returns 404
      const missingRes = await fetch(`${app.baseUrl}/lessons/bulk-publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          lesson_ids: [l1.id, 9999],
          published: true,
        }),
      });
      assert.equal(missingRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('reorders and moves lessons across modules via PATCH /modules/:module_id/lessons/reorder', async () => {
    const app = await setupTestApp();
    try {
      const { module1Id, module2Id } = app.seedCourseAndModules();

      const createInModule = async (moduleId: number, slug: string): Promise<LessonDto> => {
        const res = await fetch(`${app.baseUrl}/modules/${moduleId}/lessons`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify({
            title: slug,
            slug,
            description: 'Desc',
            difficulty: 'beginner',
          }),
        });
        assert.equal(res.status, 201);
        return (await res.json()) as LessonDto;
      };

      const l1 = await createInModule(module1Id, 'mod1-a');
      const l2 = await createInModule(module1Id, 'mod1-b');
      const l3 = await createInModule(module2Id, 'mod2-a');

      // Reorder module 1 in reverse AND move l3 from module 2 into module 1 at position 2
      const reorderRes = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          lesson_ids: [l2.id, l3.id, l1.id],
        }),
      });
      assert.equal(reorderRes.status, 200);
      const reorderBody = (await reorderRes.json()) as ReorderLessonsResultDto;
      assert.equal(reorderBody.moduleId, module1Id);
      assert.deepEqual(
        reorderBody.lessons.map((l) => ({ id: l.id, moduleId: l.moduleId, order: l.order })),
        [
          { id: l2.id, moduleId: module1Id, order: 1 },
          { id: l3.id, moduleId: module1Id, order: 2 },
          { id: l1.id, moduleId: module1Id, order: 3 },
        ],
      );

      // Rejects duplicate IDs with 400
      const dupRes = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          lesson_ids: [l1.id, l1.id],
        }),
      });
      assert.equal(dupRes.status, 400);

      // Returns 404 on missing target module or missing lesson
      const missingModRes = await fetch(`${app.baseUrl}/modules/9999/lessons/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ lesson_ids: [l1.id] }),
      });
      assert.equal(missingModRes.status, 404);

      const missingLessonRes = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons/reorder`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ lesson_ids: [l1.id, 9999] }),
      });
      assert.equal(missingLessonRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('deletes a lesson via DELETE /lessons/:lesson_id and cleans up its HLS directory on disk', async () => {
    const app = await setupTestApp();
    try {
      const { module1Id } = app.seedCourseAndModules();

      const createRes = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: 'Lesson With HLS',
          slug: 'lesson-with-hls',
          description: 'Desc',
          difficulty: 'beginner',
        }),
      });
      assert.equal(createRes.status, 201);
      const lesson = (await createRes.json()) as LessonDto;

      // Seed HLS video directory & files for this lesson
      const lessonVideoDir = await app.storage.ensureLessonVideoDir(lesson.id);
      writeFileSync(join(lessonVideoDir, 'master.m3u8'), '#EXTM3U\n');
      writeFileSync(join(lessonVideoDir, '720p_000.ts'), 'segment');
      assert.equal(existsSync(lessonVideoDir), true);

      const deleteRes = await fetch(`${app.baseUrl}/lessons/${lesson.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(deleteRes.status, 204);
      assert.equal(await deleteRes.text(), '');

      // Verify both DB row and HLS folder were removed
      assert.equal(existsSync(lessonVideoDir), false);

      const secondDeleteRes = await fetch(`${app.baseUrl}/lessons/${lesson.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(secondDeleteRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('enforces admin authorization (401 unauthenticated, 403 student) on all 5 routes', async () => {
    const app = await setupTestApp();
    try {
      const { module1Id } = app.seedCourseAndModules();

      const requests: readonly { readonly method: string; readonly path: string; readonly body?: unknown }[] =
        [
          {
            method: 'POST',
            path: `/modules/${module1Id}/lessons`,
            body: { title: 'T', slug: 't-1', description: 'D', difficulty: 'beginner' },
          },
          {
            method: 'PATCH',
            path: '/lessons/bulk-publish',
            body: { lesson_ids: [1], published: true },
          },
          {
            method: 'PATCH',
            path: '/lessons/1',
            body: { title: 'Updated' },
          },
          {
            method: 'PATCH',
            path: `/modules/${module1Id}/lessons/reorder`,
            body: { lesson_ids: [1] },
          },
          {
            method: 'DELETE',
            path: '/lessons/1',
          },
        ];

      for (const req of requests) {
        const unauthRes = await fetch(`${app.baseUrl}${req.path}`, {
          method: req.method,
          ...(req.body !== undefined
            ? {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(req.body),
              }
            : {}),
        });
        assert.equal(unauthRes.status, 401);

        const forbiddenRes = await fetch(`${app.baseUrl}${req.path}`, {
          method: req.method,
          headers: {
            Authorization: 'Bearer student-token',
            ...(req.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(req.body !== undefined ? { body: JSON.stringify(req.body) } : {}),
        });
        assert.equal(forbiddenRes.status, 403);
      }
    } finally {
      await app.close();
    }
  });

  it('supports Stage 2 repository helpers: findBySlugWithCourse, setVideoPending, and clearLessonVideo', async () => {
    const app = await setupTestApp();
    try {
      const { courseId, module1Id } = app.seedCourseAndModules();

      const createRes = await fetch(`${app.baseUrl}/modules/${module1Id}/lessons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          title: 'Stage 2 Helper Check',
          slug: 'stage-2-helper-check',
          description: 'Desc',
          difficulty: 'beginner',
        }),
      });
      assert.equal(createRes.status, 201);
      const lesson = (await createRes.json()) as LessonDto;
      app.setVideoState(lesson.id, 'ready', 300);

      const withUoW = createUnitOfWork(app.dbPath, {
        lessons: createLessonsRepository,
      });

      await withUoW({ lessons: true }, (repos) => {
        const bySlug = repos.lessons.findBySlugWithCourse('stage-2-helper-check');
        assert.notEqual(bySlug, null);
        if (bySlug !== null) {
          assert.equal(bySlug.id, lesson.id);
          assert.equal(bySlug.courseId, courseId);
          assert.equal(bySlug.videoStatus, 'ready');
          assert.equal(bySlug.videoDuration, 300);
        }

        assert.equal(repos.lessons.findBySlugWithCourse('does-not-exist'), null);

        const pending = repos.lessons.setVideoPending(lesson.id, '2026-01-01T11:00:00.000-03:00');
        assert.notEqual(pending, null);
        if (pending !== null) {
          assert.equal(pending.videoStatus, 'pending');
          assert.equal(pending.videoDuration, null);
        }

        const cleared = repos.lessons.clearLessonVideo(lesson.id, '2026-01-01T12:00:00.000-03:00');
        assert.notEqual(cleared, null);
        if (cleared !== null) {
          assert.equal(cleared.videoStatus, null);
          assert.equal(cleared.videoDuration, null);
        }
      });
    } finally {
      await app.close();
    }
  });
});
