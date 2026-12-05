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
  createProgressRepository,
  registerProgressRoutes,
  type CourseProgressDto,
  type UserLessonProgressDto,
} from '../src/modules/progress/index.ts';
import { unauthorizedError } from '../src/shared/errors.ts';

interface ErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

interface SeededFixture {
  readonly adminId: number;
  readonly studentWithPlanId: number;
  readonly studentWithoutPlanId: number;
  readonly studentExpiredPlanId: number;
  readonly courseId: number;
  readonly emptyCourseId: number;
  readonly otherCourseId: number;
  readonly mod1Id: number;
  readonly mod2Id: number;
  readonly freePublishedLessonId: number;
  readonly paidPublishedLesson1Id: number;
  readonly paidPublishedLesson2Id: number;
  readonly unpublishedLessonId: number;
  readonly otherCourseLessonId: number;
}

interface TestHarness {
  readonly baseUrl: string;
  readonly dbPath: string;
  readonly seed: SeededFixture;
  readonly advanceClock: (iso: string) => void;
  readonly close: () => Promise<void>;
}

const FIXED_INITIAL_NOW = '2026-06-01T12:00:00.000-03:00';
const TS = '2026-01-01T10:00:00.000-03:00';

const seedDatabase = (dbPath: string): SeededFixture => {
  const db = openDatabase(dbPath);
  try {
    const insertUser = db.prepare(
      `INSERT INTO users (email, username, password_hash, role, created_at, updated_at)
       VALUES (?, ?, 'hash', ?, ?, ?)`,
    );
    const adminId = Number(
      insertUser.run('admin@example.com', 'admin', 'admin', TS, TS).lastInsertRowid,
    );
    const studentWithPlanId = Number(
      insertUser.run('paid@example.com', 'paid_student', 'student', TS, TS).lastInsertRowid,
    );
    const studentWithoutPlanId = Number(
      insertUser.run('free@example.com', 'free_student', 'student', TS, TS).lastInsertRowid,
    );
    const studentExpiredPlanId = Number(
      insertUser.run('expired@example.com', 'expired_student', 'student', TS, TS).lastInsertRowid,
    );

    const insertCourse = db.prepare(
      `INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?)`,
    );
    const courseId = Number(
      insertCourse.run('TypeScript Mastery', 'ts-mastery', 'Main course', TS, TS).lastInsertRowid,
    );
    const emptyCourseId = Number(
      insertCourse.run('Empty Course', 'empty-course', 'No lessons yet', TS, TS).lastInsertRowid,
    );
    const otherCourseId = Number(
      insertCourse.run('Other Course', 'other-course', 'Separate course', TS, TS).lastInsertRowid,
    );

    const insertModule = db.prepare(
      `INSERT INTO modules (course_id, title, "order", created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    // Insert mod2 before mod1 with reversed "order" to test ORDER BY modules."order" ASC
    const mod2Id = Number(insertModule.run(courseId, 'Module 2', 2, TS, TS).lastInsertRowid);
    const mod1Id = Number(insertModule.run(courseId, 'Module 1', 1, TS, TS).lastInsertRowid);
    const otherModId = Number(
      insertModule.run(otherCourseId, 'Other Module', 1, TS, TS).lastInsertRowid,
    );

    const insertLesson = db.prepare(
      `INSERT INTO lessons (
         module_id, title, slug, description, difficulty,
         video_status, video_duration, content_blocks, reading_duration,
         is_free, published, "order", created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, NULL, NULL, '[]', 0, ?, ?, ?, ?, ?)`,
    );

    // Module 1: order 2 (published free), order 1 (published paid) -> tests lessons."order" ASC
    const freePublishedLessonId = Number(
      insertLesson.run(mod1Id, 'Free Intro', 'free-intro', 'Desc', 'beginner', 1, 1, 2, TS, TS)
        .lastInsertRowid,
    );
    const paidPublishedLesson1Id = Number(
      insertLesson.run(mod1Id, 'Paid Basics', 'paid-basics', 'Desc', 'beginner', 0, 1, 1, TS, TS)
        .lastInsertRowid,
    );

    // Module 2: order 1 (published paid), order 2 (unpublished)
    const paidPublishedLesson2Id = Number(
      insertLesson.run(
        mod2Id,
        'Advanced Types',
        'advanced-types',
        'Desc',
        'intermediate',
        0,
        1,
        1,
        TS,
        TS,
      ).lastInsertRowid,
    );
    const unpublishedLessonId = Number(
      insertLesson.run(mod2Id, 'Draft Lesson', 'draft-lesson', 'Desc', 'advanced', 1, 0, 2, TS, TS)
        .lastInsertRowid,
    );

    const otherCourseLessonId = Number(
      insertLesson.run(
        otherModId,
        'Other Paid Lesson',
        'other-paid',
        'Desc',
        'beginner',
        0,
        1,
        1,
        TS,
        TS,
      ).lastInsertRowid,
    );

    // Plans & subscriptions
    const insertPlan = db.prepare(
      `INSERT INTO plans (name, value, created_at, updated_at) VALUES (?, ?, ?, ?)`,
    );
    const mainPlanId = Number(insertPlan.run('Pro Plan', 99.9, TS, TS).lastInsertRowid);

    db.prepare('INSERT INTO plan_courses (plan_id, course_id) VALUES (?, ?)').run(
      mainPlanId,
      courseId,
    );

    const insertUserPlan = db.prepare(
      `INSERT INTO user_plan (user_id, plan_id, payment_value, created_at, expires_at)
       VALUES (?, ?, 99.9, ?, ?)`,
    );
    // Active plan expires in the future relative to FIXED_INITIAL_NOW
    insertUserPlan.run(studentWithPlanId, mainPlanId, TS, '2026-12-31T23:59:59.000-03:00');
    // Expired plan expired before FIXED_INITIAL_NOW
    insertUserPlan.run(studentExpiredPlanId, mainPlanId, TS, '2026-05-01T00:00:00.000-03:00');

    return {
      adminId,
      studentWithPlanId,
      studentWithoutPlanId,
      studentExpiredPlanId,
      courseId,
      emptyCourseId,
      otherCourseId,
      mod1Id,
      mod2Id,
      freePublishedLessonId,
      paidPublishedLesson1Id,
      paidPublishedLesson2Id,
      unpublishedLessonId,
      otherCourseLessonId,
    };
  } finally {
    db.close();
  }
};

const createTestAuthMiddleware = (seed: SeededFixture): Middleware => {
  const tokenMap = new Map<string, { readonly userId: number; readonly role: string }>([
    ['Bearer admin-token', { userId: seed.adminId, role: 'admin' }],
    ['Bearer paid-student-token', { userId: seed.studentWithPlanId, role: 'student' }],
    ['Bearer free-student-token', { userId: seed.studentWithoutPlanId, role: 'student' }],
    ['Bearer expired-student-token', { userId: seed.studentExpiredPlanId, role: 'student' }],
  ]);

  return (ctx, next) => {
    const header = ctx.request.headers.authorization;
    const authUser = typeof header === 'string' ? tokenMap.get(header) : undefined;
    if (authUser === undefined) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Authentication required');
    }
    return next({ auth: authUser });
  };
};

const setupTestApp = async (): Promise<TestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-progress-test-'));
  const dbPath = join(tempDir, 'test.sqlite');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  const seed = seedDatabase(dbPath);
  const withUoW = createUnitOfWork(dbPath, {
    progress: createProgressRepository,
  });

  let currentNow = FIXED_INITIAL_NOW;
  const requireAuth = createTestAuthMiddleware(seed);

  const router: Router = registerProgressRoutes(createRouter(), {
    withUoW,
    requireAuth,
    now: () => currentNow,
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
    seed,
    advanceClock: (iso: string): void => {
      currentNow = iso;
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

describe('progress module (HTTP + SQLite)', () => {
  it('returns 401 UNAUTHORIZED when unauthenticated on all 4 progress routes', async () => {
    const app = await setupTestApp();
    try {
      const getRes = await fetch(`${app.baseUrl}/courses/${app.seed.courseId}/progress`);
      assert.equal(getRes.status, 401);
      assert.equal(((await getRes.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');

      const patchRes = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/progress`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ watched_seconds: 10 }),
        },
      );
      assert.equal(patchRes.status, 401);
      assert.equal(((await patchRes.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');

      const completeRes = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/complete`,
        { method: 'POST' },
      );
      assert.equal(completeRes.status, 401);
      assert.equal(((await completeRes.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');

      const uncompleteRes = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/complete`,
        { method: 'DELETE' },
      );
      assert.equal(uncompleteRes.status, 401);
      assert.equal(((await uncompleteRes.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');
    } finally {
      await app.close();
    }
  });

  it('enforces lesson access rules: 403 for paid lessons without active plan, 200 for free/active-plan/admin', async () => {
    const app = await setupTestApp();
    try {
      const {
        freePublishedLessonId,
        paidPublishedLesson1Id,
        otherCourseLessonId,
        unpublishedLessonId,
      } = app.seed;

      // Student without plan: 403 on paid lesson across PATCH, POST, DELETE
      const forbiddenPatch = await fetch(
        `${app.baseUrl}/lessons/${paidPublishedLesson1Id}/progress`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer free-student-token',
          },
          body: JSON.stringify({ watched_seconds: 30 }),
        },
      );
      assert.equal(forbiddenPatch.status, 403);
      assert.equal(((await forbiddenPatch.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      const forbiddenComplete = await fetch(
        `${app.baseUrl}/lessons/${paidPublishedLesson1Id}/complete`,
        {
          method: 'POST',
          headers: { Authorization: 'Bearer free-student-token' },
        },
      );
      assert.equal(forbiddenComplete.status, 403);
      assert.equal(((await forbiddenComplete.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      const forbiddenUncomplete = await fetch(
        `${app.baseUrl}/lessons/${paidPublishedLesson1Id}/complete`,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer free-student-token' },
        },
      );
      assert.equal(forbiddenUncomplete.status, 403);
      assert.equal(((await forbiddenUncomplete.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      // Student with expired plan: 403 on paid lesson
      const expiredPatch = await fetch(
        `${app.baseUrl}/lessons/${paidPublishedLesson1Id}/progress`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer expired-student-token',
          },
          body: JSON.stringify({ watched_seconds: 15 }),
        },
      );
      assert.equal(expiredPatch.status, 403);
      assert.equal(((await expiredPatch.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      // Student with active plan for courseId: 403 on lesson belonging to unlinked otherCourseId
      const unlinkedCoursePatch = await fetch(
        `${app.baseUrl}/lessons/${otherCourseLessonId}/progress`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer paid-student-token',
          },
          body: JSON.stringify({ watched_seconds: 20 }),
        },
      );
      assert.equal(unlinkedCoursePatch.status, 403);
      assert.equal(((await unlinkedCoursePatch.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      // Student without plan: 200 on free published lesson
      const freePatch = await fetch(`${app.baseUrl}/lessons/${freePublishedLessonId}/progress`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer free-student-token',
        },
        body: JSON.stringify({ watched_seconds: 45 }),
      });
      assert.equal(freePatch.status, 200);
      const freeProgress = (await freePatch.json()) as UserLessonProgressDto;
      assert.equal(freeProgress.watchedSeconds, 45);
      assert.equal(freeProgress.completed, false);

      // Student with active plan: 200 on paid published lesson
      const paidPatch = await fetch(`${app.baseUrl}/lessons/${paidPublishedLesson1Id}/progress`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer paid-student-token',
        },
        body: JSON.stringify({ watched_seconds: 90 }),
      });
      assert.equal(paidPatch.status, 200);
      const paidProgress = (await paidPatch.json()) as UserLessonProgressDto;
      assert.equal(paidProgress.watchedSeconds, 90);

      // Admin: 200 on any paid lesson without a plan, and even unpublished lessons
      const adminPaidComplete = await fetch(
        `${app.baseUrl}/lessons/${otherCourseLessonId}/complete`,
        {
          method: 'POST',
          headers: { Authorization: 'Bearer admin-token' },
        },
      );
      assert.equal(adminPaidComplete.status, 200);
      const adminPaidDto = (await adminPaidComplete.json()) as UserLessonProgressDto;
      assert.equal(adminPaidDto.completed, true);

      const adminUnpublishedComplete = await fetch(
        `${app.baseUrl}/lessons/${unpublishedLessonId}/complete`,
        {
          method: 'POST',
          headers: { Authorization: 'Bearer admin-token' },
        },
      );
      assert.equal(adminUnpublishedComplete.status, 200);
      assert.equal(((await adminUnpublishedComplete.json()) as UserLessonProgressDto).completed, true);
    } finally {
      await app.close();
    }
  });

  it('preserves watched_seconds across complete, repeated complete, and uncomplete, and preserves completed across watched_seconds updates', async () => {
    const app = await setupTestApp();
    try {
      const lessonId = app.seed.paidPublishedLesson1Id;

      // 1. Update watched_seconds to 120
      const patch1 = await fetch(`${app.baseUrl}/lessons/${lessonId}/progress`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer paid-student-token',
        },
        body: JSON.stringify({ watched_seconds: 120 }),
      });
      assert.equal(patch1.status, 200);
      const dto1 = (await patch1.json()) as UserLessonProgressDto;
      assert.equal(dto1.watchedSeconds, 120);
      assert.equal(dto1.completed, false);
      assert.equal(dto1.completedAt, null);
      assert.equal(dto1.updatedAt, FIXED_INITIAL_NOW);

      // 2. Mark completed -> preserves watched_seconds = 120, sets completedAt
      const completeTime = '2026-06-01T12:05:00.000-03:00';
      app.advanceClock(completeTime);
      const complete1 = await fetch(`${app.baseUrl}/lessons/${lessonId}/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(complete1.status, 200);
      const dto2 = (await complete1.json()) as UserLessonProgressDto;
      assert.equal(dto2.id, dto1.id);
      assert.equal(dto2.watchedSeconds, 120);
      assert.equal(dto2.completed, true);
      assert.equal(dto2.completedAt, completeTime);
      assert.equal(dto2.updatedAt, completeTime);

      // 3. Re-complete -> preserves original completedAt and watchedSeconds
      const laterTime = '2026-06-01T12:10:00.000-03:00';
      app.advanceClock(laterTime);
      const complete2 = await fetch(`${app.baseUrl}/lessons/${lessonId}/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(complete2.status, 200);
      const dto3 = (await complete2.json()) as UserLessonProgressDto;
      assert.equal(dto3.watchedSeconds, 120);
      assert.equal(dto3.completed, true);
      assert.equal(dto3.completedAt, completeTime);
      assert.equal(dto3.updatedAt, laterTime);

      // 4. Update watched_seconds while completed -> preserves completed = true & completedAt
      const watchMoreTime = '2026-06-01T12:12:00.000-03:00';
      app.advanceClock(watchMoreTime);
      const patch2 = await fetch(`${app.baseUrl}/lessons/${lessonId}/progress`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer paid-student-token',
        },
        body: JSON.stringify({ watched_seconds: 185 }),
      });
      assert.equal(patch2.status, 200);
      const dto4 = (await patch2.json()) as UserLessonProgressDto;
      assert.equal(dto4.watchedSeconds, 185);
      assert.equal(dto4.completed, true);
      assert.equal(dto4.completedAt, completeTime);
      assert.equal(dto4.updatedAt, watchMoreTime);

      // 5. Uncomplete -> resets completed = false & completedAt = null, preserves watched_seconds = 185
      const uncompleteTime = '2026-06-01T12:15:00.000-03:00';
      app.advanceClock(uncompleteTime);
      const uncomplete = await fetch(`${app.baseUrl}/lessons/${lessonId}/complete`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(uncomplete.status, 200);
      const dto5 = (await uncomplete.json()) as UserLessonProgressDto;
      assert.equal(dto5.id, dto1.id);
      assert.equal(dto5.watchedSeconds, 185);
      assert.equal(dto5.completed, false);
      assert.equal(dto5.completedAt, null);
      assert.equal(dto5.updatedAt, uncompleteTime);

      // 6. Idempotent DELETE on a lesson with no prior user_lessons row
      const idempotentDelete = await fetch(
        `${app.baseUrl}/lessons/${app.seed.paidPublishedLesson2Id}/complete`,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer paid-student-token' },
        },
      );
      assert.equal(idempotentDelete.status, 200);
      const dto6 = (await idempotentDelete.json()) as UserLessonProgressDto;
      assert.equal(dto6.watchedSeconds, 0);
      assert.equal(dto6.completed, false);
      assert.equal(dto6.completedAt, null);
    } finally {
      await app.close();
    }
  });

  it('calculates course completionPercentage over published lessons only and orders lessons by module and lesson order', async () => {
    const app = await setupTestApp();
    try {
      const {
        courseId,
        emptyCourseId,
        mod1Id,
        mod2Id,
        freePublishedLessonId,
        paidPublishedLesson1Id,
        paidPublishedLesson2Id,
        unpublishedLessonId,
      } = app.seed;

      // Empty course (0 published lessons) -> 0%
      const emptyRes = await fetch(`${app.baseUrl}/courses/${emptyCourseId}/progress`, {
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(emptyRes.status, 200);
      const emptyDto = (await emptyRes.json()) as CourseProgressDto;
      assert.deepEqual(emptyDto, {
        courseId: emptyCourseId,
        totalPublishedLessons: 0,
        completedLessons: 0,
        completionPercentage: 0,
        lessons: [],
      });

      // Initial progress on main course (3 published lessons, 1 unpublished ignored)
      const initialRes = await fetch(`${app.baseUrl}/courses/${courseId}/progress`, {
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(initialRes.status, 200);
      const initialDto = (await initialRes.json()) as CourseProgressDto;
      assert.equal(initialDto.courseId, courseId);
      assert.equal(initialDto.totalPublishedLessons, 3);
      assert.equal(initialDto.completedLessons, 0);
      assert.equal(initialDto.completionPercentage, 0);
      assert.deepEqual(
        initialDto.lessons.map((l) => ({
          lessonId: l.lessonId,
          moduleId: l.moduleId,
          slug: l.slug,
        })),
        [
          { lessonId: paidPublishedLesson1Id, moduleId: mod1Id, slug: 'paid-basics' },
          { lessonId: freePublishedLessonId, moduleId: mod1Id, slug: 'free-intro' },
          { lessonId: paidPublishedLesson2Id, moduleId: mod2Id, slug: 'advanced-types' },
        ],
      );

      // Admin marks the unpublished lesson complete -> should NOT affect published count or percentage
      const adminUnpub = await fetch(`${app.baseUrl}/lessons/${unpublishedLessonId}/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(adminUnpub.status, 200);

      const adminProgressRes = await fetch(`${app.baseUrl}/courses/${courseId}/progress`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(adminProgressRes.status, 200);
      const adminProgress = (await adminProgressRes.json()) as CourseProgressDto;
      assert.equal(adminProgress.totalPublishedLessons, 3);
      assert.equal(adminProgress.completedLessons, 0);
      assert.equal(adminProgress.completionPercentage, 0);

      // Paid student watches free lesson & completes 1 of 3 -> 33.33%
      await fetch(`${app.baseUrl}/lessons/${freePublishedLessonId}/progress`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer paid-student-token',
        },
        body: JSON.stringify({ watched_seconds: 55 }),
      });
      await fetch(`${app.baseUrl}/lessons/${paidPublishedLesson1Id}/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer paid-student-token' },
      });

      const oneOfThreeRes = await fetch(`${app.baseUrl}/courses/${courseId}/progress`, {
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      const oneOfThree = (await oneOfThreeRes.json()) as CourseProgressDto;
      assert.equal(oneOfThree.totalPublishedLessons, 3);
      assert.equal(oneOfThree.completedLessons, 1);
      assert.equal(oneOfThree.completionPercentage, 33.33);
      const lesson0 = oneOfThree.lessons[0];
      const lesson1 = oneOfThree.lessons[1];
      assert.ok(lesson0 !== undefined);
      assert.ok(lesson1 !== undefined);
      assert.equal(lesson0.completed, true);
      assert.equal(lesson1.watchedSeconds, 55);
      assert.equal(lesson1.completed, false);

      // Complete 2 of 3 -> 66.67%
      await fetch(`${app.baseUrl}/lessons/${freePublishedLessonId}/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      const twoOfThreeRes = await fetch(`${app.baseUrl}/courses/${courseId}/progress`, {
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      const twoOfThree = (await twoOfThreeRes.json()) as CourseProgressDto;
      assert.equal(twoOfThree.completedLessons, 2);
      assert.equal(twoOfThree.completionPercentage, 66.67);

      // Complete 3 of 3 -> 100%
      await fetch(`${app.baseUrl}/lessons/${paidPublishedLesson2Id}/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      const threeOfThreeRes = await fetch(`${app.baseUrl}/courses/${courseId}/progress`, {
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      const threeOfThree = (await threeOfThreeRes.json()) as CourseProgressDto;
      assert.equal(threeOfThree.completedLessons, 3);
      assert.equal(threeOfThree.completionPercentage, 100);

      // Progress is isolated per user: free-student still sees 0%
      const otherUserRes = await fetch(`${app.baseUrl}/courses/${courseId}/progress`, {
        headers: { Authorization: 'Bearer free-student-token' },
      });
      const otherUserProgress = (await otherUserRes.json()) as CourseProgressDto;
      assert.equal(otherUserProgress.completedLessons, 0);
      assert.equal(otherUserProgress.completionPercentage, 0);
    } finally {
      await app.close();
    }
  });

  it('returns 404 Not Found for missing courses/lessons or unpublished lessons accessed by non-admin, and 400 on invalid input', async () => {
    const app = await setupTestApp();
    try {
      // Missing course
      const missingCourse = await fetch(`${app.baseUrl}/courses/99999/progress`, {
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(missingCourse.status, 404);
      assert.equal(((await missingCourse.json()) as ErrorPayload).error.code, 'NOT_FOUND');

      // Missing lesson
      const missingLessonPatch = await fetch(`${app.baseUrl}/lessons/99999/progress`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify({ watched_seconds: 10 }),
      });
      assert.equal(missingLessonPatch.status, 404);

      const missingLessonComplete = await fetch(`${app.baseUrl}/lessons/99999/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-token' },
      });
      assert.equal(missingLessonComplete.status, 404);

      // Unpublished lesson for student (even if is_free = 1) -> 404
      const studentUnpublishedPatch = await fetch(
        `${app.baseUrl}/lessons/${app.seed.unpublishedLessonId}/progress`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer paid-student-token',
          },
          body: JSON.stringify({ watched_seconds: 10 }),
        },
      );
      assert.equal(studentUnpublishedPatch.status, 404);
      assert.equal(
        ((await studentUnpublishedPatch.json()) as ErrorPayload).error.code,
        'NOT_FOUND',
      );

      const studentUnpublishedComplete = await fetch(
        `${app.baseUrl}/lessons/${app.seed.unpublishedLessonId}/complete`,
        {
          method: 'POST',
          headers: { Authorization: 'Bearer free-student-token' },
        },
      );
      assert.equal(studentUnpublishedComplete.status, 404);

      // Validation errors (400)
      const invalidCourseParam = await fetch(`${app.baseUrl}/courses/abc/progress`, {
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(invalidCourseParam.status, 400);
      assert.equal(
        ((await invalidCourseParam.json()) as ErrorPayload).error.code,
        'VALIDATION_ERROR',
      );

      const invalidLessonParam = await fetch(`${app.baseUrl}/lessons/0/complete`, {
        method: 'POST',
        headers: { Authorization: 'Bearer paid-student-token' },
      });
      assert.equal(invalidLessonParam.status, 400);
      assert.equal(
        ((await invalidLessonParam.json()) as ErrorPayload).error.code,
        'VALIDATION_ERROR',
      );

      const negativeWatched = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/progress`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer free-student-token',
          },
          body: JSON.stringify({ watched_seconds: -5 }),
        },
      );
      assert.equal(negativeWatched.status, 400);
      assert.equal(((await negativeWatched.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');

      const floatWatched = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/progress`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer free-student-token',
          },
          body: JSON.stringify({ watched_seconds: 12.5 }),
        },
      );
      assert.equal(floatWatched.status, 400);
      assert.equal(((await floatWatched.json()) as ErrorPayload).error.code, 'VALIDATION_ERROR');
    } finally {
      await app.close();
    }
  });
});
