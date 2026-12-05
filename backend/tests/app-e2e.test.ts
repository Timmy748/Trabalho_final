import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
} from '../src/adapters/cookies.js';
import { createApp, type AppInstance } from '../src/app.js';
import type { EnvConfig } from '../src/config/env.js';
import { openDatabase } from '../src/infra/db/connection.js';
import type { AuthResponseDto, LogoutResponseDto } from '../src/modules/auth/index.js';
import type { CategoryDto } from '../src/modules/categories/index.js';
import type {
  CourseDetailsDto,
  CourseDto,
  CoursesListDto,
  PublishCourseLessonsResultDto,
} from '../src/modules/courses/index.js';
import type {
  LessonDto,
  LessonVideoStatusDto,
  LessonWithCourseDto,
  UploadLessonVideoResultDto,
} from '../src/modules/lessons/index.js';
import type { ModuleDto, ModulesListDto } from '../src/modules/modules/index.js';
import type { PlanDetailsDto, PlanDto } from '../src/modules/plans/index.js';
import type {
  CourseProgressDto,
  UserLessonProgressDto,
} from '../src/modules/progress/index.js';
import type { UserPlanDto } from '../src/modules/users/dtos.js';

const execFileAsync = promisify(execFile);

interface ErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

interface CookieJar {
  readonly applySetCookies: (setCookies: readonly string[]) => void;
  readonly getCookieHeader: () => string;
  readonly getValue: (name: string) => string | undefined;
  readonly getRawAttributes: (name: string) => string | undefined;
}

const createCookieJar = (): CookieJar => {
  const values = new Map<string, string>();
  const rawAttributes = new Map<string, string>();

  const applySetCookies = (setCookies: readonly string[]): void => {
    for (const header of setCookies) {
      const parts = header.split(';').map((part) => part.trim());
      const nameValue = parts[0];
      if (nameValue === undefined) {
        continue;
      }
      const eqIndex = nameValue.indexOf('=');
      if (eqIndex <= 0) {
        continue;
      }
      const name = nameValue.slice(0, eqIndex).trim();
      const rawVal = nameValue.slice(eqIndex + 1).trim();
      const decodedVal = decodeURIComponent(rawVal);

      rawAttributes.set(name, header);

      const isCleared =
        decodedVal === '' ||
        parts.some((part) => part.toLowerCase() === 'max-age=0');

      if (isCleared) {
        values.delete(name);
      } else {
        values.set(name, decodedVal);
      }
    }
  };

  const getCookieHeader = (): string =>
    Array.from(values.entries())
      .map(([name, val]) => `${name}=${encodeURIComponent(val)}`)
      .join('; ');

  return {
    applySetCookies,
    getCookieHeader,
    getValue: (name: string): string | undefined => values.get(name),
    getRawAttributes: (name: string): string | undefined => rawAttributes.get(name),
  };
};

interface AppTestHarness {
  readonly app: AppInstance;
  readonly baseUrl: string;
  readonly tempDir: string;
  readonly config: EnvConfig;
  readonly close: () => Promise<void>;
}

const createTestConfig = (tempDir: string): EnvConfig =>
  Object.freeze({
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    dbPath: join(tempDir, 'e2e.sqlite'),
    storagePath: join(tempDir, 'storage'),
    maxVideoUploadBytes: 50 * 1024 * 1024,
    passwordPepper: 'e2e-test-pepper-secret',
    jwtSecret: 'e2e-test-jwt-secret-key-32-chars!',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 604800,
    cookieSecure: false,
    cookieSameSite: 'Lax',
    corsOrigin: 'http://localhost:5173',
    ffmpegPath: process.env.FFMPEG_PATH ?? '/usr/bin/ffmpeg',
    ffprobePath: process.env.FFPROBE_PATH ?? '/usr/bin/ffprobe',
    adminEmail: 'admin@e2e.test',
    adminUsername: 'e2e_admin',
    adminPassword: 'AdminStrongPassword123!',
  });

const startE2EApp = async (): Promise<AppTestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-app-e2e-'));
  const config = createTestConfig(tempDir);
  const app = createApp(config);
  await app.ensureReady();

  const server = http.createServer(app.listener);
  await new Promise<void>((resolveListen) => {
    server.listen(0, '127.0.0.1', () => {
      resolveListen();
    });
  });

  const address = server.address() as AddressInfo;

  return {
    app,
    baseUrl: `http://127.0.0.1:${address.port}`,
    tempDir,
    config,
    close: async (): Promise<void> => {
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((error?: Error) => {
          if (error !== undefined) {
            rejectClose(error);
            return;
          }
          resolveClose();
        });
      });
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
};

const requestWithJar = async (
  baseUrl: string,
  path: string,
  options: {
    readonly method?: string;
    readonly jar?: CookieJar;
    readonly jsonBody?: unknown;
    readonly headers?: Readonly<Record<string, string>>;
  } = {},
): Promise<Response> => {
  const headers: Record<string, string> = {
    ...(options.headers ?? {}),
  };

  if (options.jar !== undefined) {
    const cookieHeader = options.jar.getCookieHeader();
    if (cookieHeader !== '') {
      headers.Cookie = cookieHeader;
    }
  }

  let body: string | undefined;
  if (options.jsonBody !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.jsonBody);
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(body !== undefined ? { body } : {}),
  });

  if (options.jar !== undefined) {
    const setCookies = res.headers.getSetCookie();
    if (setCookies.length > 0) {
      options.jar.applySetCookies(setCookies);
    }
  }

  return res;
};

const generateSyntheticMp4 = async (ffmpegPath: string, outputPath: string): Promise<void> => {
  await execFileAsync(ffmpegPath, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=duration=1:size=640x360:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    outputPath,
  ]);
};

const pollUntilVideoReady = async (
  baseUrl: string,
  lessonId: number,
  adminJar: CookieJar,
  timeoutMs = 30000,
): Promise<LessonVideoStatusDto> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await requestWithJar(baseUrl, `/lessons/${lessonId}/video/status`, {
      jar: adminJar,
    });
    assert.equal(res.status, 200);
    const statusDto = (await res.json()) as LessonVideoStatusDto;
    if (statusDto.videoStatus === 'ready') {
      return statusDto;
    }
    if (statusDto.videoStatus === 'failed') {
      assert.fail(`HLS transcoding failed for lesson ${lessonId}`);
    }
    await new Promise<void>((resolveDelay) => {
      setTimeout(resolveDelay, 150);
    });
  }
  assert.fail(`Timed out waiting for lesson ${lessonId} video transcode to become ready`);
};

const parseFirstSegmentFromPlaylist = (playlistContent: string): string => {
  const segmentLine = playlistContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== '' && !line.startsWith('#'));
  assert.ok(segmentLine !== undefined, 'Expected at least one media segment in HLS playlist');
  return segmentLine;
};

describe('Full Application E2E Integration', () => {
  it('runs migrations, idempotent admin seed, full admin/student workflow with real FFmpeg HLS, progress, auth rotation, and routing errors', async () => {
    const harness = await startE2EApp();

    try {
      // 1. Verify ensureReady() is idempotent and seeded exactly one admin user
      await harness.app.ensureReady();
      const dbCheck = openDatabase(harness.config.dbPath);
      try {
        const countRow = dbCheck
          .prepare('SELECT COUNT(*) AS count FROM users WHERE email = ?')
          .get(harness.config.adminEmail);
        assert.equal(Number(countRow?.count), 1);
      } finally {
        dbCheck.close();
      }

      // 2. Verify 404 & 405 (Allow header) and CORS preflight across the wired app
      const notFoundRes = await fetch(`${harness.baseUrl}/non-existent-endpoint`);
      assert.equal(notFoundRes.status, 404);
      const notFoundBody = (await notFoundRes.json()) as ErrorPayload;
      assert.equal(notFoundBody.error.code, 'NOT_FOUND');

      const methodNotAllowedRes = await fetch(`${harness.baseUrl}/categories`, {
        method: 'DELETE',
      });
      assert.equal(methodNotAllowedRes.status, 405);
      const allowHeader = methodNotAllowedRes.headers.get('allow');
      assert.ok(allowHeader !== null);
      assert.ok(allowHeader.includes('GET'));
      assert.ok(allowHeader.includes('POST'));
      const methodNotAllowedBody = (await methodNotAllowedRes.json()) as ErrorPayload;
      assert.equal(methodNotAllowedBody.error.code, 'METHOD_NOT_ALLOWED');

      const preflightRes = await fetch(`${harness.baseUrl}/courses`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' },
      });
      assert.equal(preflightRes.status, 204);
      assert.equal(
        preflightRes.headers.get('access-control-allow-origin'),
        'http://localhost:5173',
      );
      assert.equal(preflightRes.headers.get('access-control-allow-credentials'), 'true');

      // 3. Admin login via HttpOnly cookies (manual cookie jar)
      const adminJar = createCookieJar();
      const adminLoginRes = await requestWithJar(harness.baseUrl, '/auth/login', {
        method: 'POST',
        jar: adminJar,
        jsonBody: {
          email: harness.config.adminEmail,
          password: harness.config.adminPassword,
        },
      });
      assert.equal(adminLoginRes.status, 200);
      const adminLoginBody = (await adminLoginRes.json()) as AuthResponseDto;
      assert.equal(adminLoginBody.user.role, 'admin');
      assert.equal(adminLoginBody.user.email, harness.config.adminEmail);
      assert.ok(adminJar.getValue(ACCESS_TOKEN_COOKIE) !== undefined);
      assert.ok(adminJar.getValue(REFRESH_TOKEN_COOKIE) !== undefined);
      const adminAccessAttr = adminJar.getRawAttributes(ACCESS_TOKEN_COOKIE) ?? '';
      assert.ok(adminAccessAttr.includes('HttpOnly'));
      assert.ok(adminAccessAttr.includes('SameSite=Lax'));

      // 4. Admin creates category, course linked to category, module, and 2 lessons
      const createCategoryRes = await requestWithJar(harness.baseUrl, '/categories', {
        method: 'POST',
        jar: adminJar,
        jsonBody: { name: 'TypeScript' },
      });
      assert.equal(createCategoryRes.status, 201);
      const category = (await createCategoryRes.json()) as CategoryDto;
      assert.equal(category.name, 'TypeScript');

      const createCourseRes = await requestWithJar(harness.baseUrl, '/courses', {
        method: 'POST',
        jar: adminJar,
        jsonBody: {
          name: 'Fullstack TypeScript Mastery',
          slug: 'fullstack-typescript-mastery',
          description: 'Build production apps with strict functional TypeScript.',
          category_ids: [category.id],
        },
      });
      assert.equal(createCourseRes.status, 201);
      const course = (await createCourseRes.json()) as CourseDto;
      assert.deepEqual(course.categoryIds, [category.id]);

      const createModuleRes = await requestWithJar(
        harness.baseUrl,
        `/courses/${course.id}/modules`,
        {
          method: 'POST',
          jar: adminJar,
          jsonBody: { title: 'Module 1: Core Foundations', order: 1 },
        },
      );
      assert.equal(createModuleRes.status, 201);
      const courseModule = (await createModuleRes.json()) as ModuleDto;
      assert.equal(courseModule.courseId, course.id);

      // Verify aligned GET /courses/:slug/modules route works alongside GET /courses/:slug
      const listModulesRes = await requestWithJar(
        harness.baseUrl,
        `/courses/${course.id}/modules`,
        { jar: adminJar },
      );
      assert.equal(listModulesRes.status, 200);
      const listModulesBody = (await listModulesRes.json()) as ModulesListDto;
      assert.equal(listModulesBody.modules.length, 1);
      assert.equal(listModulesBody.modules[0]?.id, courseModule.id);

      const createFreeLessonRes = await requestWithJar(
        harness.baseUrl,
        `/modules/${courseModule.id}/lessons`,
        {
          method: 'POST',
          jar: adminJar,
          jsonBody: {
            title: 'Lesson 1: Free Introduction',
            slug: 'lesson-1-free-introduction',
            description: 'Public preview lesson with reading blocks and HLS video.',
            difficulty: 'beginner',
            content_blocks: [
              {
                title: 'Why TypeScript?',
                body: 'Static types catch bugs early.',
                cite: 'TypeScript Docs',
                image: 'https://example.com/ts-intro.png',
              },
            ],
            reading_duration: 180,
            is_free: true,
            published: false,
            order: 1,
          },
        },
      );
      assert.equal(createFreeLessonRes.status, 201);
      const freeLesson = (await createFreeLessonRes.json()) as LessonDto;
      assert.equal(freeLesson.isFree, true);
      assert.equal(freeLesson.readingDuration, 180);
      assert.equal(freeLesson.contentBlocks.length, 1);
      const firstFreeBlock = freeLesson.contentBlocks[0];
      assert.ok(firstFreeBlock !== undefined);
      assert.equal(firstFreeBlock.cite, 'TypeScript Docs');
      assert.equal(firstFreeBlock.image, 'https://example.com/ts-intro.png');

      const createPaidLessonRes = await requestWithJar(
        harness.baseUrl,
        `/modules/${courseModule.id}/lessons`,
        {
          method: 'POST',
          jar: adminJar,
          jsonBody: {
            title: 'Lesson 2: Paid Deep Dive',
            slug: 'lesson-2-paid-deep-dive',
            description: 'Subscriber-only lesson.',
            difficulty: 'advanced',
            content_blocks: [
              {
                title: 'Type-Level Programming',
                body: 'Conditional and mapped types in action.',
                cite: null,
                image: null,
              },
            ],
            reading_duration: 300,
            is_free: false,
            published: false,
            order: 2,
          },
        },
      );
      assert.equal(createPaidLessonRes.status, 201);
      const paidLesson = (await createPaidLessonRes.json()) as LessonDto;
      assert.equal(paidLesson.isFree, false);
      assert.equal(paidLesson.readingDuration, 300);

      // 5. Admin creates plan and links course to plan
      const createPlanRes = await requestWithJar(harness.baseUrl, '/plans', {
        method: 'POST',
        jar: adminJar,
        jsonBody: { name: 'Pro Annual Plan', value: 19900 },
      });
      assert.equal(createPlanRes.status, 201);
      const plan = (await createPlanRes.json()) as PlanDto;

      const linkCourseRes = await requestWithJar(
        harness.baseUrl,
        `/plans/${plan.id}/courses`,
        {
          method: 'POST',
          jar: adminJar,
          jsonBody: { course_ids: [course.id] },
        },
      );
      assert.equal(linkCourseRes.status, 200);
      const planDetails = (await linkCourseRes.json()) as PlanDetailsDto;
      assert.equal(planDetails.courses.length, 1);
      assert.equal(planDetails.courses[0]?.id, course.id);

      // 6. Admin generates synthetic MP4 and uploads to both lessons via multipart/form-data
      const sampleVideoPath = join(harness.tempDir, 'synthetic-lesson.mp4');
      await generateSyntheticMp4(harness.config.ffmpegPath, sampleVideoPath);
      const sampleVideoBytes = await readFile(sampleVideoPath);

      for (const targetLessonId of [freeLesson.id, paidLesson.id]) {
        const form = new FormData();
        form.append(
          'video',
          new Blob([sampleVideoBytes], { type: 'video/mp4' }),
          `lesson-${targetLessonId}.mp4`,
        );

        const uploadRes = await fetch(`${harness.baseUrl}/lessons/${targetLessonId}/video`, {
          method: 'POST',
          headers: {
            Cookie: adminJar.getCookieHeader(),
          },
          body: form,
        });
        assert.equal(uploadRes.status, 202);
        const uploadBody = (await uploadRes.json()) as UploadLessonVideoResultDto;
        assert.equal(uploadBody.lessonId, targetLessonId);
        assert.equal(uploadBody.videoStatus, 'pending');
      }

      const freeVideoStatus = await pollUntilVideoReady(
        harness.baseUrl,
        freeLesson.id,
        adminJar,
      );
      assert.equal(freeVideoStatus.videoStatus, 'ready');
      assert.ok(
        freeVideoStatus.videoDuration !== null && freeVideoStatus.videoDuration >= 1,
      );

      const paidVideoStatus = await pollUntilVideoReady(
        harness.baseUrl,
        paidLesson.id,
        adminJar,
      );
      assert.equal(paidVideoStatus.videoStatus, 'ready');
      assert.ok(
        paidVideoStatus.videoDuration !== null && paidVideoStatus.videoDuration >= 1,
      );

      // 7. Admin publishes all lessons in the course via PATCH /courses/:course_id/lessons/publish
      const publishRes = await requestWithJar(
        harness.baseUrl,
        `/courses/${course.id}/lessons/publish`,
        {
          method: 'PATCH',
          jar: adminJar,
          jsonBody: { published: true },
        },
      );
      assert.equal(publishRes.status, 200);
      const publishBody = (await publishRes.json()) as PublishCourseLessonsResultDto;
      assert.equal(publishBody.courseId, course.id);
      assert.equal(publishBody.published, true);
      assert.equal(publishBody.updatedCount, 2);

      // 8. Student registers via POST /auth/register (cookie jar)
      const studentJar = createCookieJar();
      const registerRes = await requestWithJar(harness.baseUrl, '/auth/register', {
        method: 'POST',
        jar: studentJar,
        jsonBody: {
          email: 'student@e2e.test',
          username: 'student_e2e',
          password: 'StudentPassword123!',
        },
      });
      assert.equal(registerRes.status, 201);
      const registerBody = (await registerRes.json()) as AuthResponseDto;
      assert.equal(registerBody.user.role, 'student');
      const studentId = registerBody.user.id;
      assert.ok(studentJar.getValue(ACCESS_TOKEN_COOKIE) !== undefined);
      assert.ok(studentJar.getValue(REFRESH_TOKEN_COOKIE) !== undefined);

      // 9. Public catalog & course details
      const catalogRes = await fetch(
        `${harness.baseUrl}/courses?category_id=${category.id}&search=Mastery`,
      );
      assert.equal(catalogRes.status, 200);
      const catalogBody = (await catalogRes.json()) as CoursesListDto;
      assert.equal(catalogBody.courses.length, 1);
      assert.equal(catalogBody.courses[0]?.slug, course.slug);

      const courseDetailsRes = await fetch(`${harness.baseUrl}/courses/${course.slug}`);
      assert.equal(courseDetailsRes.status, 200);
      const courseDetailsBody = (await courseDetailsRes.json()) as CourseDetailsDto;
      assert.equal(courseDetailsBody.modules.length, 1);
      assert.equal(courseDetailsBody.modules[0]?.lessons.length, 2);

      // 10. Student accesses free lesson & streams master.m3u8, 720p.m3u8, and .ts segment via cookie
      const freeLessonRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${freeLesson.slug}`,
        { jar: studentJar },
      );
      assert.equal(freeLessonRes.status, 200);
      const fetchedFreeLesson = (await freeLessonRes.json()) as LessonWithCourseDto;
      assert.equal(fetchedFreeLesson.slug, freeLesson.slug);
      assert.equal(fetchedFreeLesson.videoStatus, 'ready');
      assert.equal(fetchedFreeLesson.readingDuration, 180);

      const masterPlaylistRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${freeLesson.slug}/stream/master.m3u8`,
        { jar: studentJar },
      );
      assert.equal(masterPlaylistRes.status, 200);
      assert.equal(
        masterPlaylistRes.headers.get('content-type'),
        'application/vnd.apple.mpegurl',
      );
      const masterPlaylistText = await masterPlaylistRes.text();
      assert.ok(masterPlaylistText.includes('720p.m3u8'));
      assert.ok(masterPlaylistText.includes('1080p.m3u8'));

      const variant720Res = await requestWithJar(
        harness.baseUrl,
        `/lessons/${freeLesson.slug}/stream/720p.m3u8`,
        { jar: studentJar },
      );
      assert.equal(variant720Res.status, 200);
      const variant720Text = await variant720Res.text();
      const firstFreeSegment = parseFirstSegmentFromPlaylist(variant720Text);

      const freeSegmentRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${freeLesson.slug}/stream/${firstFreeSegment}`,
        { jar: studentJar },
      );
      assert.equal(freeSegmentRes.status, 200);
      assert.equal(freeSegmentRes.headers.get('content-type'), 'video/mp2t');
      const freeSegmentBytes = Buffer.from(await freeSegmentRes.arrayBuffer());
      assert.ok(freeSegmentBytes.byteLength > 0);

      // 11. Student gets 403 on paid lesson before plan assignment
      const unpaidDetailRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${paidLesson.slug}`,
        { jar: studentJar },
      );
      assert.equal(unpaidDetailRes.status, 403);

      const unpaidStreamRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${paidLesson.slug}/stream/master.m3u8`,
        { jar: studentJar },
      );
      assert.equal(unpaidStreamRes.status, 403);

      // 12. Admin assigns plan to student
      const assignPlanRes = await requestWithJar(
        harness.baseUrl,
        `/users/${studentId}/plan`,
        {
          method: 'POST',
          jar: adminJar,
          jsonBody: {
            plan_id: plan.id,
            payment_value: 19900,
            duration_days: 30,
          },
        },
      );
      assert.equal(assignPlanRes.status, 201);
      const assignedPlan = (await assignPlanRes.json()) as UserPlanDto;
      assert.equal(assignedPlan.user_id, studentId);
      assert.equal(assignedPlan.plan_id, plan.id);

      // 13. Student now accesses & streams paid lesson with HTTP 206 Range
      const paidDetailRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${paidLesson.slug}`,
        { jar: studentJar },
      );
      assert.equal(paidDetailRes.status, 200);

      const paid720Res = await requestWithJar(
        harness.baseUrl,
        `/lessons/${paidLesson.slug}/stream/720p.m3u8`,
        { jar: studentJar },
      );
      assert.equal(paid720Res.status, 200);
      const paid720Text = await paid720Res.text();
      const firstPaidSegment = parseFirstSegmentFromPlaylist(paid720Text);

      const paidRangeRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${paidLesson.slug}/stream/${firstPaidSegment}`,
        {
          jar: studentJar,
          headers: { Range: 'bytes=0-511' },
        },
      );
      assert.equal(paidRangeRes.status, 206);
      assert.equal(paidRangeRes.headers.get('accept-ranges'), 'bytes');
      const contentRange = paidRangeRes.headers.get('content-range');
      assert.ok(contentRange?.startsWith('bytes 0-511/'));
      const partialChunk = Buffer.from(await paidRangeRes.arrayBuffer());
      assert.equal(partialChunk.byteLength, 512);

      // 14. Student updates watched_seconds, completes lessons, checks course progress (50% -> 100%)
      const watchRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${freeLesson.id}/progress`,
        {
          method: 'PATCH',
          jar: studentJar,
          jsonBody: { watched_seconds: 42 },
        },
      );
      assert.equal(watchRes.status, 200);
      const watchBody = (await watchRes.json()) as UserLessonProgressDto;
      assert.equal(watchBody.watchedSeconds, 42);
      assert.equal(watchBody.completed, false);

      const completeFirstRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${freeLesson.id}/complete`,
        {
          method: 'POST',
          jar: studentJar,
        },
      );
      assert.equal(completeFirstRes.status, 200);
      const completeFirstBody = (await completeFirstRes.json()) as UserLessonProgressDto;
      assert.equal(completeFirstBody.completed, true);
      assert.ok(completeFirstBody.completedAt !== null);

      const halfProgressRes = await requestWithJar(
        harness.baseUrl,
        `/courses/${course.id}/progress`,
        { jar: studentJar },
      );
      assert.equal(halfProgressRes.status, 200);
      const halfProgress = (await halfProgressRes.json()) as CourseProgressDto;
      assert.equal(halfProgress.totalPublishedLessons, 2);
      assert.equal(halfProgress.completedLessons, 1);
      assert.equal(halfProgress.completionPercentage, 50);

      const completeSecondRes = await requestWithJar(
        harness.baseUrl,
        `/lessons/${paidLesson.id}/complete`,
        {
          method: 'POST',
          jar: studentJar,
        },
      );
      assert.equal(completeSecondRes.status, 200);

      const fullProgressRes = await requestWithJar(
        harness.baseUrl,
        `/courses/${course.id}/progress`,
        { jar: studentJar },
      );
      assert.equal(fullProgressRes.status, 200);
      const fullProgress = (await fullProgressRes.json()) as CourseProgressDto;
      assert.equal(fullProgress.totalPublishedLessons, 2);
      assert.equal(fullProgress.completedLessons, 2);
      assert.equal(fullProgress.completionPercentage, 100);

      // 15. Student refreshes token with rotation (empty body, cookie-based)
      const previousRefreshToken = studentJar.getValue(REFRESH_TOKEN_COOKIE);
      assert.ok(previousRefreshToken !== undefined);

      const refreshRes = await requestWithJar(harness.baseUrl, '/auth/refresh', {
        method: 'POST',
        jar: studentJar,
      });
      assert.equal(refreshRes.status, 200);
      const refreshBody = (await refreshRes.json()) as AuthResponseDto;
      assert.equal(refreshBody.user.id, studentId);
      const rotatedRefreshToken = studentJar.getValue(REFRESH_TOKEN_COOKIE);
      assert.ok(rotatedRefreshToken !== undefined);
      assert.notEqual(rotatedRefreshToken, previousRefreshToken);

      // Replaying revoked refresh token must fail with 401
      const replayRes = await fetch(`${harness.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: {
          Cookie: `${REFRESH_TOKEN_COOKIE}=${encodeURIComponent(previousRefreshToken)}`,
        },
      });
      assert.equal(replayRes.status, 401);

      // Rotated cookie works on protected /users/me
      const meAfterRefreshRes = await requestWithJar(harness.baseUrl, '/users/me', {
        jar: studentJar,
      });
      assert.equal(meAfterRefreshRes.status, 200);

      // 16. Student logs out (cookies cleared + refresh token revoked)
      const logoutRes = await requestWithJar(harness.baseUrl, '/auth/logout', {
        method: 'POST',
        jar: studentJar,
      });
      assert.equal(logoutRes.status, 200);
      const logoutBody = (await logoutRes.json()) as LogoutResponseDto;
      assert.equal(logoutBody.ok, true);
      assert.equal(studentJar.getValue(ACCESS_TOKEN_COOKIE), undefined);
      assert.equal(studentJar.getValue(REFRESH_TOKEN_COOKIE), undefined);

      const meAfterLogoutRes = await requestWithJar(harness.baseUrl, '/users/me', {
        jar: studentJar,
      });
      assert.equal(meAfterLogoutRes.status, 401);

      // 17. Student logs back in and soft-deletes account (DELETE /users/me)
      const reloginRes = await requestWithJar(harness.baseUrl, '/auth/login', {
        method: 'POST',
        jar: studentJar,
        jsonBody: {
          email: 'student@e2e.test',
          password: 'StudentPassword123!',
        },
      });
      assert.equal(reloginRes.status, 200);

      const deleteMeRes = await requestWithJar(harness.baseUrl, '/users/me', {
        method: 'DELETE',
        jar: studentJar,
      });
      assert.equal(deleteMeRes.status, 200);
      const deleteMeBody = (await deleteMeRes.json()) as { readonly deleted: boolean };
      assert.equal(deleteMeBody.deleted, true);
      assert.equal(studentJar.getValue(ACCESS_TOKEN_COOKIE), undefined);
      assert.equal(studentJar.getValue(REFRESH_TOKEN_COOKIE), undefined);

      // Soft-deleted user cannot log in anymore (403 inactive)
      const loginAfterDeleteRes = await requestWithJar(harness.baseUrl, '/auth/login', {
        method: 'POST',
        jsonBody: {
          email: 'student@e2e.test',
          password: 'StudentPassword123!',
        },
      });
      assert.equal(loginAfterDeleteRes.status, 403);
    } finally {
      await harness.close();
    }
  });
});
