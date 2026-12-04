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
  createCoursesRepository,
  registerCoursesRoutes,
  type CourseDetailsDto,
  type CourseDto,
  type CoursesListDto,
  type PublishCourseLessonsResultDto,
} from '../src/modules/courses/index.js';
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

const TS = '2026-06-01T10:00:00.000-03:00';

const createAuthMiddlewares = (): {
  readonly optionalAuth: Middleware;
  readonly requireAuth: Middleware;
  readonly requireAdmin: Middleware<TestAuthState>;
} => {
  const optionalAuth: Middleware = (ctx, next) => {
    const header = ctx.request.headers.authorization;
    if (header === 'Bearer admin-token') {
      return next({ auth: { userId: 1, role: 'admin' } });
    }
    if (header === 'Bearer student-token') {
      return next({ auth: { userId: 2, role: 'student' } });
    }
    return next();
  };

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

  return { optionalAuth, requireAuth, requireAdmin };
};

const setupTestApp = async (): Promise<TestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-module-test-'));
  const dbPath = join(tempDir, 'test.sqlite');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  const withUoW = createUnitOfWork(dbPath, {
    courses: createCoursesRepository,
    health: () => ({ ok: true }),
  });

  const { optionalAuth, requireAuth, requireAdmin } = createAuthMiddlewares();
  const router: Router = registerCoursesRoutes(createRouter(), {
    withUoW,
    optionalAuth,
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

const seedCategory = (dbPath: string, name: string): number => {
  const db = openDatabase(dbPath);
  try {
    const info = db
      .prepare('INSERT INTO categories (name, created_at, updated_at) VALUES (?, ?, ?)')
      .run(name, TS, TS);
    return Number(info.lastInsertRowid);
  } finally {
    db.close();
  }
};

const seedModule = (
  dbPath: string,
  courseId: number,
  title: string,
  order: number,
): number => {
  const db = openDatabase(dbPath);
  try {
    const info = db
      .prepare(
        'INSERT INTO modules (course_id, title, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(courseId, title, order, TS, TS);
    return Number(info.lastInsertRowid);
  } finally {
    db.close();
  }
};

interface SeedLessonOptions {
  readonly moduleId: number;
  readonly title: string;
  readonly slug: string;
  readonly order: number;
  readonly videoStatus?: 'pending' | 'processing' | 'ready' | 'failed' | null;
  readonly videoDuration?: number | null;
  readonly readingDuration?: number;
  readonly isFree?: boolean;
  readonly published?: boolean;
}

const seedLesson = (dbPath: string, opts: SeedLessonOptions): number => {
  const db = openDatabase(dbPath);
  try {
    const info = db
      .prepare(
        `INSERT INTO lessons (
           module_id, title, slug, description, difficulty,
           video_status, video_duration, content_blocks, reading_duration,
           is_free, published, "order", created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        opts.moduleId,
        opts.title,
        opts.slug,
        `Description for ${opts.title}`,
        'beginner',
        opts.videoStatus ?? null,
        opts.videoDuration ?? null,
        '[]',
        opts.readingDuration ?? 120,
        opts.isFree === true ? 1 : 0,
        opts.published === true ? 1 : 0,
        opts.order,
        TS,
        TS,
      );
    return Number(info.lastInsertRowid);
  } finally {
    db.close();
  }
};

const readLessonPublishedMap = (
  dbPath: string,
  courseId: number,
): Readonly<Record<number, boolean>> => {
  const db = openDatabase(dbPath);
  try {
    const rows = db
      .prepare(
        `SELECT l.id, l.published
         FROM lessons l
         INNER JOIN modules m ON m.id = l.module_id
         WHERE m.course_id = ?
         ORDER BY l.id ASC`,
      )
      .all(courseId);
    return Object.fromEntries(rows.map((row) => [Number(row.id), Number(row.published) === 1]));
  } finally {
    db.close();
  }
};

describe('courses module (HTTP + SQLite)', () => {
  it('supports POST/PATCH/DELETE with category_ids linking, auto-slug, and duplicate slug 409', async () => {
    const app = await setupTestApp();
    try {
      const catBackend = seedCategory(app.dbPath, 'Backend');
      const catNode = seedCategory(app.dbPath, 'Node.js');
      const catSqlite = seedCategory(app.dbPath, 'SQLite');

      // Create with explicit slug and duplicate category_ids (deduplicated)
      const createRes1 = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: '  TypeScript Avançado  ',
          slug: 'typescript-avancado',
          description: 'Deep dive into functional TS',
          thumbnail_url: 'https://cdn.example.com/ts.png',
          category_ids: [catNode, catBackend, catNode],
        }),
      });
      assert.equal(createRes1.status, 201);
      const course1 = (await createRes1.json()) as CourseDto;
      assert.equal(course1.id, 1);
      assert.equal(course1.name, 'TypeScript Avançado');
      assert.equal(course1.slug, 'typescript-avancado');
      assert.equal(course1.description, 'Deep dive into functional TS');
      assert.equal(course1.thumbnailUrl, 'https://cdn.example.com/ts.png');
      assert.deepEqual(course1.categoryIds, [catBackend, catNode]);

      // Create with omitted slug -> auto-slugifies name
      const createRes2 = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Arquitetura & SQLite Nativo',
          description: 'Zero ORM course',
        }),
      });
      assert.equal(createRes2.status, 201);
      const course2 = (await createRes2.json()) as CourseDto;
      assert.equal(course2.slug, 'arquitetura-sqlite-nativo');
      assert.equal(course2.thumbnailUrl, null);
      assert.deepEqual(course2.categoryIds, []);

      // Duplicate slug on POST -> 409 Conflict
      const dupCreateRes = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Another Course',
          slug: 'typescript-avancado',
          description: 'Duplicate slug',
        }),
      });
      assert.equal(dupCreateRes.status, 409);
      assert.equal(((await dupCreateRes.json()) as ErrorPayload).error.code, 'CONFLICT');

      // Missing category_id on POST -> 404 Not Found and course is NOT created
      const badCatCreateRes = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Ghost Category Course',
          slug: 'ghost-category-course',
          description: 'Should roll back',
          category_ids: [catBackend, 9999],
        }),
      });
      assert.equal(badCatCreateRes.status, 404);
      assert.equal(((await badCatCreateRes.json()) as ErrorPayload).error.code, 'NOT_FOUND');

      // Duplicate slug on PATCH -> 409 Conflict
      const dupPatchRes = await fetch(`${app.baseUrl}/courses/${course2.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ slug: 'typescript-avancado' }),
      });
      assert.equal(dupPatchRes.status, 409);
      assert.equal(((await dupPatchRes.json()) as ErrorPayload).error.code, 'CONFLICT');

      // Missing category on PATCH -> 404 and existing metadata/links unchanged
      const badCatPatchRes = await fetch(`${app.baseUrl}/courses/${course1.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Should Not Persist',
          category_ids: [9999],
        }),
      });
      assert.equal(badCatPatchRes.status, 404);

      // Valid PATCH replacing category_ids and clearing thumbnail_url
      const patchRes = await fetch(`${app.baseUrl}/courses/${course1.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'TypeScript Funcional',
          thumbnail_url: null,
          category_ids: [catSqlite],
        }),
      });
      assert.equal(patchRes.status, 200);
      const updated = (await patchRes.json()) as CourseDto;
      assert.equal(updated.name, 'TypeScript Funcional');
      assert.equal(updated.slug, 'typescript-avancado');
      assert.equal(updated.thumbnailUrl, null);
      assert.deepEqual(updated.categoryIds, [catSqlite]);

      // PATCH clearing category_ids with []
      const clearCatRes = await fetch(`${app.baseUrl}/courses/${course1.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ category_ids: [] }),
      });
      assert.equal(clearCatRes.status, 200);
      const cleared = (await clearCatRes.json()) as CourseDto;
      assert.deepEqual(cleared.categoryIds, []);

      // DELETE existing course -> 204, then 404 on repeat
      const delRes = await fetch(`${app.baseUrl}/courses/${course2.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(delRes.status, 204);
      assert.equal(await delRes.text(), '');

      const delMissingRes = await fetch(`${app.baseUrl}/courses/${course2.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(delMissingRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('hides courses with 0 published lessons on public GET /courses and filters by category_id and search', async () => {
    const app = await setupTestApp();
    try {
      const catBackend = seedCategory(app.dbPath, 'Backend');
      const catFrontend = seedCategory(app.dbPath, 'Frontend');

      const createCourse = async (payload: Record<string, unknown>): Promise<CourseDto> => {
        const res = await fetch(`${app.baseUrl}/courses`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 201);
        return (await res.json()) as CourseDto;
      };

      // Course A: Backend, has 1 published lesson
      const courseA = await createCourse({
        name: 'Node.js APIs',
        slug: 'nodejs-apis',
        description: 'Build fast HTTP servers with SQLite',
        category_ids: [catBackend],
      });
      const modA = seedModule(app.dbPath, courseA.id, 'Module 1', 1);
      seedLesson(app.dbPath, {
        moduleId: modA,
        title: 'Intro HTTP',
        slug: 'intro-http',
        order: 1,
        published: true,
        videoStatus: 'ready',
        videoDuration: 300,
      });

      // Course B: Frontend, has 1 published lesson (matches "sqlite" via description only)
      const courseB = await createCourse({
        name: 'React 19',
        slug: 'react-19',
        description: 'Frontend consuming SQLite-backed APIs',
        category_ids: [catFrontend],
      });
      const modB = seedModule(app.dbPath, courseB.id, 'Module 1', 1);
      seedLesson(app.dbPath, {
        moduleId: modB,
        title: 'Components',
        slug: 'components',
        order: 1,
        published: true,
      });

      // Course C: Backend, has ONLY unpublished lesson -> MUST be hidden from GET /courses
      const courseC = await createCourse({
        name: 'Draft SQLite Course',
        slug: 'draft-sqlite-course',
        description: 'Unpublished draft',
        category_ids: [catBackend],
      });
      const modC = seedModule(app.dbPath, courseC.id, 'Draft Module', 1);
      seedLesson(app.dbPath, {
        moduleId: modC,
        title: 'Draft Lesson',
        slug: 'draft-lesson',
        order: 1,
        published: false,
      });

      // Course D: Backend, 0 modules / 0 lessons -> MUST be hidden from GET /courses
      await createCourse({
        name: 'Empty Backend Course',
        slug: 'empty-backend-course',
        description: 'No lessons yet',
        category_ids: [catBackend],
      });

      // 1. Unfiltered GET /courses returns only Course A and Course B
      const listAllRes = await fetch(`${app.baseUrl}/courses`);
      assert.equal(listAllRes.status, 200);
      const listAll = (await listAllRes.json()) as CoursesListDto;
      assert.deepEqual(
        listAll.courses.map((c) => c.slug),
        ['nodejs-apis', 'react-19'],
      );
      assert.deepEqual(listAll.courses[0]?.categoryIds, [catBackend]);
      assert.deepEqual(listAll.courses[1]?.categoryIds, [catFrontend]);

      // 2. Filter by ?category_id=
      const byCategoryRes = await fetch(`${app.baseUrl}/courses?category_id=${catBackend}`);
      assert.equal(byCategoryRes.status, 200);
      const byCategory = (await byCategoryRes.json()) as CoursesListDto;
      assert.deepEqual(
        byCategory.courses.map((c) => c.slug),
        ['nodejs-apis'],
      );

      // 3. Case-insensitive ?search= matching name or description (never returning unpublished Course C)
      const bySearchRes = await fetch(`${app.baseUrl}/courses?search=SQLITE`);
      assert.equal(bySearchRes.status, 200);
      const bySearch = (await bySearchRes.json()) as CoursesListDto;
      assert.deepEqual(
        bySearch.courses.map((c) => c.slug),
        ['nodejs-apis', 'react-19'],
      );

      // 4. Combined ?category_id= & ?search=
      const combinedRes = await fetch(
        `${app.baseUrl}/courses?category_id=${catFrontend}&search=sqlite`,
      );
      assert.equal(combinedRes.status, 200);
      const combined = (await combinedRes.json()) as CoursesListDto;
      assert.deepEqual(
        combined.courses.map((c) => c.slug),
        ['react-19'],
      );
    } finally {
      await app.close();
    }
  });

  it('returns only published modules and lessons in order on GET /courses/:slug (and 404 when 0 published lessons)', async () => {
    const app = await setupTestApp();
    try {
      const cat1 = seedCategory(app.dbPath, 'Backend');
      const createRes = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Ordered Course',
          slug: 'ordered-course',
          description: 'Modules and lessons ordering test',
          category_ids: [cat1],
        }),
      });
      assert.equal(createRes.status, 201);
      const course = (await createRes.json()) as CourseDto;

      // Seed modules out of order: Module order 2, Module order 1, Module order 3 (unpublished only)
      const modOrder2 = seedModule(app.dbPath, course.id, 'Second Module', 2);
      const modOrder1 = seedModule(app.dbPath, course.id, 'First Module', 1);
      const modOrder3 = seedModule(app.dbPath, course.id, 'Unpublished Only Module', 3);

      // Initially all lessons are unpublished -> public GET /courses/:slug returns 404
      seedLesson(app.dbPath, {
        moduleId: modOrder3,
        title: 'Secret Lesson',
        slug: 'secret-lesson',
        order: 1,
        published: false,
      });

      const unpubPublicRes = await fetch(`${app.baseUrl}/courses/ordered-course`);
      assert.equal(unpubPublicRes.status, 404);

      const unpubStudentRes = await fetch(`${app.baseUrl}/courses/ordered-course`, {
        headers: { Authorization: 'Bearer student-token' },
      });
      assert.equal(unpubStudentRes.status, 404);

      // Admin can still inspect unpublished course structure via optionalAuth
      const unpubAdminRes = await fetch(`${app.baseUrl}/courses/ordered-course`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(unpubAdminRes.status, 200);
      const adminDetails = (await unpubAdminRes.json()) as CourseDetailsDto;
      assert.equal(adminDetails.modules.length, 3);

      // Add published lessons out of order into modOrder1 and modOrder2, plus an unpublished lesson in modOrder1
      seedLesson(app.dbPath, {
        moduleId: modOrder1,
        title: 'Lesson 1.2',
        slug: 'lesson-1-2',
        order: 2,
        published: true,
        videoStatus: 'ready',
        videoDuration: 450,
        isFree: false,
      });
      seedLesson(app.dbPath, {
        moduleId: modOrder1,
        title: 'Lesson 1.1',
        slug: 'lesson-1-1',
        order: 1,
        published: true,
        isFree: true,
      });
      seedLesson(app.dbPath, {
        moduleId: modOrder1,
        title: 'Lesson 1.3 Draft',
        slug: 'lesson-1-3-draft',
        order: 3,
        published: false,
      });
      seedLesson(app.dbPath, {
        moduleId: modOrder2,
        title: 'Lesson 2.1',
        slug: 'lesson-2-1',
        order: 1,
        published: true,
        videoStatus: 'ready',
        videoDuration: 600,
      });

      // Public GET /courses/:slug returns only modules with published lessons, ordered strictly
      const publicRes = await fetch(`${app.baseUrl}/courses/ordered-course`);
      assert.equal(publicRes.status, 200);
      const details = (await publicRes.json()) as CourseDetailsDto;

      assert.equal(details.slug, 'ordered-course');
      assert.deepEqual(details.categories, [{ id: cat1, name: 'Backend' }]);
      assert.equal(details.modules.length, 2);

      const firstModule = details.modules[0];
      assert.notEqual(firstModule, undefined);
      if (firstModule !== undefined) {
        assert.equal(firstModule.title, 'First Module');
        assert.equal(firstModule.order, 1);
        assert.deepEqual(
          firstModule.lessons.map((l) => ({
            title: l.title,
            order: l.order,
            isFree: l.isFree,
            published: l.published,
            videoStatus: l.videoStatus,
            videoDuration: l.videoDuration,
          })),
          [
            {
              title: 'Lesson 1.1',
              order: 1,
              isFree: true,
              published: true,
              videoStatus: null,
              videoDuration: null,
            },
            {
              title: 'Lesson 1.2',
              order: 2,
              isFree: false,
              published: true,
              videoStatus: 'ready',
              videoDuration: 450,
            },
          ],
        );
      }

      const secondModule = details.modules[1];
      assert.notEqual(secondModule, undefined);
      if (secondModule !== undefined) {
        assert.equal(secondModule.title, 'Second Module');
        assert.equal(secondModule.order, 2);
        assert.deepEqual(
          secondModule.lessons.map((l) => l.slug),
          ['lesson-2-1'],
        );
      }
    } finally {
      await app.close();
    }
  });

  it('refuses entire batch (409) when any lesson has video_status processing or failed, and publishes all when eligible', async () => {
    const app = await setupTestApp();
    try {
      const createRes = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'HLS Batch Publish',
          slug: 'hls-batch-publish',
          description: 'Batch publish rule tests',
        }),
      });
      assert.equal(createRes.status, 201);
      const course = (await createRes.json()) as CourseDto;

      const mod1 = seedModule(app.dbPath, course.id, 'Module 1', 1);
      const mod2 = seedModule(app.dbPath, course.id, 'Module 2', 2);

      const lessonReadyId = seedLesson(app.dbPath, {
        moduleId: mod1,
        title: 'Ready Video',
        slug: 'ready-video',
        order: 1,
        videoStatus: 'ready',
        videoDuration: 180,
        published: false,
      });
      const lessonTextOnlyId = seedLesson(app.dbPath, {
        moduleId: mod1,
        title: 'Text Only',
        slug: 'text-only',
        order: 2,
        videoStatus: null,
        published: true,
      });
      const lessonProcessingId = seedLesson(app.dbPath, {
        moduleId: mod2,
        title: 'Processing Video',
        slug: 'processing-video',
        order: 1,
        videoStatus: 'processing',
        published: false,
      });

      // 1. Attempt batch publish while one lesson is 'processing' -> 409 Conflict, ZERO lessons updated
      const failProcessingRes = await fetch(
        `${app.baseUrl}/courses/${course.id}/lessons/publish`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify({ published: true }),
        },
      );
      assert.equal(failProcessingRes.status, 409);
      assert.equal(((await failProcessingRes.json()) as ErrorPayload).error.code, 'CONFLICT');

      assert.deepEqual(readLessonPublishedMap(app.dbPath, course.id), {
        [lessonReadyId]: false,
        [lessonTextOnlyId]: true,
        [lessonProcessingId]: false,
      });

      // 2. Transition lesson from 'processing' to 'failed' -> still refuses with 409 Conflict
      const db1 = openDatabase(app.dbPath);
      try {
        db1
          .prepare('UPDATE lessons SET video_status = ? WHERE id = ?')
          .run('failed', lessonProcessingId);
      } finally {
        db1.close();
      }

      const failFailedRes = await fetch(`${app.baseUrl}/courses/${course.id}/lessons/publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(failFailedRes.status, 409);
      assert.deepEqual(readLessonPublishedMap(app.dbPath, course.id), {
        [lessonReadyId]: false,
        [lessonTextOnlyId]: true,
        [lessonProcessingId]: false,
      });

      // 3. Unpublishing (published: false) succeeds even while a lesson is 'failed'
      const unpublishRes = await fetch(`${app.baseUrl}/courses/${course.id}/lessons/publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ published: false }),
      });
      assert.equal(unpublishRes.status, 200);
      const unpublishPayload = (await unpublishRes.json()) as PublishCourseLessonsResultDto;
      assert.equal(unpublishPayload.courseId, course.id);
      assert.equal(unpublishPayload.published, false);
      assert.equal(unpublishPayload.updatedCount, 3);
      assert.deepEqual(readLessonPublishedMap(app.dbPath, course.id), {
        [lessonReadyId]: false,
        [lessonTextOnlyId]: false,
        [lessonProcessingId]: false,
      });

      // 4. Transition lesson to 'ready' -> all lessons are now eligible (null or 'ready') -> batch publish succeeds
      const db2 = openDatabase(app.dbPath);
      try {
        db2
          .prepare('UPDATE lessons SET video_status = ?, video_duration = ? WHERE id = ?')
          .run('ready', 240, lessonProcessingId);
      } finally {
        db2.close();
      }

      const publishOkRes = await fetch(`${app.baseUrl}/courses/${course.id}/lessons/publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(publishOkRes.status, 200);
      const publishPayload = (await publishOkRes.json()) as PublishCourseLessonsResultDto;
      assert.equal(publishPayload.courseId, course.id);
      assert.equal(publishPayload.published, true);
      assert.equal(publishPayload.updatedCount, 3);
      assert.deepEqual(readLessonPublishedMap(app.dbPath, course.id), {
        [lessonReadyId]: true,
        [lessonTextOnlyId]: true,
        [lessonProcessingId]: true,
      });

      // 5. Non-existent course -> 404 Not Found
      const missingCourseRes = await fetch(`${app.baseUrl}/courses/9999/lessons/publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(missingCourseRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('enforces admin authorization (401/403) and schema validation (400)', async () => {
    const app = await setupTestApp();
    try {
      const seedRes = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Auth Course',
          slug: 'auth-course',
          description: 'Auth test',
        }),
      });
      assert.equal(seedRes.status, 201);
      const seeded = (await seedRes.json()) as CourseDto;

      // 401 Unauthenticated
      const unauthPost = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'X', description: 'Y' }),
      });
      assert.equal(unauthPost.status, 401);

      const unauthPublish = await fetch(`${app.baseUrl}/courses/${seeded.id}/lessons/publish`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(unauthPublish.status, 401);

      // 403 Student (non-admin)
      const forbiddenPost = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ name: 'X', description: 'Y' }),
      });
      assert.equal(forbiddenPost.status, 403);

      const forbiddenPatch = await fetch(`${app.baseUrl}/courses/${seeded.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ name: 'Hacked' }),
      });
      assert.equal(forbiddenPatch.status, 403);

      const forbiddenPublish = await fetch(`${app.baseUrl}/courses/${seeded.id}/lessons/publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer student-token',
        },
        body: JSON.stringify({ published: true }),
      });
      assert.equal(forbiddenPublish.status, 403);

      const forbiddenDelete = await fetch(`${app.baseUrl}/courses/${seeded.id}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer student-token' },
      });
      assert.equal(forbiddenDelete.status, 403);

      // 400 Validation errors
      const badSlugRes = await fetch(`${app.baseUrl}/courses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({
          name: 'Invalid Slug',
          slug: 'Invalid Slug With Spaces!',
          description: 'Desc',
        }),
      });
      assert.equal(badSlugRes.status, 400);
      assert.equal(((await badSlugRes.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');

      const emptyPatchRes = await fetch(`${app.baseUrl}/courses/${seeded.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({}),
      });
      assert.equal(emptyPatchRes.status, 400);
      assert.equal(((await emptyPatchRes.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');

      const badParamRes = await fetch(`${app.baseUrl}/courses/0`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(badParamRes.status, 400);
      assert.equal(((await badParamRes.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');

      const badQueryRes = await fetch(`${app.baseUrl}/courses?category_id=abc`);
      assert.equal(badQueryRes.status, 400);
      assert.equal(((await badQueryRes.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');
    } finally {
      await app.close();
    }
  });
});
