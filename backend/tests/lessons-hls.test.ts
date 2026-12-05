import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { allMigrations } from '../migrations/index.ts';
import type { HlsDispatcher } from '../src/adapters/hls-dispatcher.ts';
import { createStorageAdapter, type StorageAdapter } from '../src/adapters/storage.ts';
import { ACCESS_TOKEN_COOKIE, createTokenAdapter } from '../src/adapters/token.ts';
import type { VideoTranscoderAdapter } from '../src/adapters/video-transcoder.ts';
import { createRequestListener, createRouter, type Router } from '../src/core/router/router.ts';
import { openDatabase } from '../src/infra/db/connection.ts';
import { runMigrations } from '../src/infra/db/migrator.ts';
import { createUnitOfWork } from '../src/infra/db/uow.ts';
import { createAuthMiddlewares } from '../src/modules/auth/index.ts';
import {
  createLessonsRepository,
  registerLessonsRoutes,
  type LessonVideoStatusDto,
  type LessonWithCourseDto,
  type UploadLessonVideoResultDto,
} from '../src/modules/lessons/index.ts';
import { processHlsJob, type HlsWorkerPayload } from '../src/workers/hls-worker-runner.ts';

interface ErrorPayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

interface SeededData {
  readonly adminId: number;
  readonly paidStudentId: number;
  readonly unpaidStudentId: number;
  readonly expiredStudentId: number;
  readonly courseId: number;
  readonly otherCourseId: number;
  readonly moduleId: number;
  readonly freePublishedLessonId: number;
  readonly paidPublishedLessonId: number;
  readonly unpublishedFreeLessonId: number;
  readonly unpublishedPaidLessonId: number;
  readonly otherCoursePaidLessonId: number;
}

interface DispatchedRecord {
  readonly job: HlsWorkerPayload;
  readonly uploadedBytes: Buffer;
}

interface TestHarness {
  readonly baseUrl: string;
  readonly dbPath: string;
  readonly storagePath: string;
  readonly storage: StorageAdapter;
  readonly seed: SeededData;
  readonly tokens: {
    readonly admin: string;
    readonly paidStudent: string;
    readonly unpaidStudent: string;
    readonly expiredStudent: string;
  };
  readonly getDispatchedJobs: () => readonly DispatchedRecord[];
  readonly setDispatcherImpl: (fn: (job: HlsWorkerPayload) => Promise<void>) => void;
  readonly setVideoState: (
    lessonId: number,
    videoStatus: 'pending' | 'processing' | 'ready' | 'failed' | null,
    videoDuration?: number | null,
  ) => void;
  readonly seedHlsFiles: (
    lessonId: number,
    files: Readonly<Record<string, Buffer | string>>,
  ) => Promise<string>;
  readonly setClock: (iso: string) => void;
  readonly close: () => Promise<void>;
}

const TS = '2026-01-01T10:00:00.000-03:00';
const INITIAL_NOW = '2026-06-01T12:00:00.000-03:00';

const buildMultipartPayload = (
  boundary: string,
  fieldName: string,
  filename: string,
  contentType: string,
  fileData: Buffer,
): Buffer => {
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8',
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return Buffer.concat([header, fileData, footer]);
};

const seedDatabase = (dbPath: string): SeededData => {
  const db = openDatabase(dbPath);
  try {
    const insertUser = db.prepare(
      `INSERT INTO users (email, username, password_hash, role, created_at, updated_at)
       VALUES (?, ?, 'hash', ?, ?, ?)`,
    );
    const adminId = Number(
      insertUser.run('admin@example.com', 'admin', 'admin', TS, TS).lastInsertRowid,
    );
    const paidStudentId = Number(
      insertUser.run('paid@example.com', 'paid_student', 'student', TS, TS).lastInsertRowid,
    );
    const unpaidStudentId = Number(
      insertUser.run('unpaid@example.com', 'unpaid_student', 'student', TS, TS).lastInsertRowid,
    );
    const expiredStudentId = Number(
      insertUser.run('expired@example.com', 'expired_student', 'student', TS, TS).lastInsertRowid,
    );

    const insertCourse = db.prepare(
      `INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?)`,
    );
    const courseId = Number(
      insertCourse.run('Node.js Architecture', 'nodejs-arch', 'Main course', TS, TS).lastInsertRowid,
    );
    const otherCourseId = Number(
      insertCourse.run('Go Systems', 'go-systems', 'Other course', TS, TS).lastInsertRowid,
    );

    const insertModule = db.prepare(
      `INSERT INTO modules (course_id, title, "order", created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const moduleId = Number(
      insertModule.run(courseId, 'Module 1', 1, TS, TS).lastInsertRowid,
    );
    const otherModuleId = Number(
      insertModule.run(otherCourseId, 'Other Module 1', 1, TS, TS).lastInsertRowid,
    );

    const insertLesson = db.prepare(
      `INSERT INTO lessons (
         module_id, title, slug, description, difficulty,
         video_status, video_duration, content_blocks, reading_duration,
         is_free, published, "order", created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, 120, ?, ?, ?, ?, ?)`,
    );

    const blocksJson = JSON.stringify([
      { title: 'Summary', body: 'Lesson content block', cite: null, image: null },
    ]);

    const freePublishedLessonId = Number(
      insertLesson.run(
        moduleId,
        'Free Published',
        'free-published',
        'Free published lesson',
        'beginner',
        blocksJson,
        1,
        1,
        1,
        TS,
        TS,
      ).lastInsertRowid,
    );
    const paidPublishedLessonId = Number(
      insertLesson.run(
        moduleId,
        'Paid Published',
        'paid-published',
        'Paid published lesson',
        'intermediate',
        blocksJson,
        0,
        1,
        2,
        TS,
        TS,
      ).lastInsertRowid,
    );
    const unpublishedFreeLessonId = Number(
      insertLesson.run(
        moduleId,
        'Unpublished Free',
        'unpublished-free',
        'Draft free lesson',
        'beginner',
        blocksJson,
        1,
        0,
        3,
        TS,
        TS,
      ).lastInsertRowid,
    );
    const unpublishedPaidLessonId = Number(
      insertLesson.run(
        moduleId,
        'Unpublished Paid',
        'unpublished-paid',
        'Draft paid lesson',
        'advanced',
        blocksJson,
        0,
        0,
        4,
        TS,
        TS,
      ).lastInsertRowid,
    );
    const otherCoursePaidLessonId = Number(
      insertLesson.run(
        otherModuleId,
        'Other Course Paid',
        'other-course-paid',
        'Paid lesson in another course',
        'intermediate',
        blocksJson,
        0,
        1,
        1,
        TS,
        TS,
      ).lastInsertRowid,
    );

    const planId = Number(
      db
        .prepare(
          `INSERT INTO plans (name, value, created_at, updated_at)
           VALUES ('Pro Plan', 99.9, ?, ?)`,
        )
        .run(TS, TS).lastInsertRowid,
    );

    db.prepare('INSERT INTO plan_courses (plan_id, course_id) VALUES (?, ?)').run(planId, courseId);

    const insertUserPlan = db.prepare(
      `INSERT INTO user_plan (user_id, plan_id, payment_value, created_at, expires_at)
       VALUES (?, ?, 99.9, ?, ?)`,
    );
    insertUserPlan.run(paidStudentId, planId, TS, '2026-07-01T12:00:00.000-03:00');
    insertUserPlan.run(expiredStudentId, planId, TS, '2026-05-01T12:00:00.000-03:00');

    return {
      adminId,
      paidStudentId,
      unpaidStudentId,
      expiredStudentId,
      courseId,
      otherCourseId,
      moduleId,
      freePublishedLessonId,
      paidPublishedLessonId,
      unpublishedFreeLessonId,
      unpublishedPaidLessonId,
      otherCoursePaidLessonId,
    };
  } finally {
    db.close();
  }
};

const setupTestApp = async (options?: {
  readonly maxVideoUploadBytes?: number;
}): Promise<TestHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-lessons-hls-test-'));
  const dbPath = join(tempDir, 'test.sqlite');
  const storagePath = join(tempDir, 'storage');

  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
  } finally {
    db.close();
  }

  const seed = seedDatabase(dbPath);
  const storage = createStorageAdapter(storagePath);
  await storage.ensureDirectories();

  const tokenAdapter = createTokenAdapter({
    jwtSecret: 'test-jwt-secret-for-lessons-hls',
    accessTokenTtlSeconds: 3600,
  });

  const [adminToken, paidToken, unpaidToken, expiredToken] = await Promise.all([
    tokenAdapter.signAccessToken({ sub: seed.adminId, role: 'admin', email: 'admin@example.com' }),
    tokenAdapter.signAccessToken({
      sub: seed.paidStudentId,
      role: 'student',
      email: 'paid@example.com',
    }),
    tokenAdapter.signAccessToken({
      sub: seed.unpaidStudentId,
      role: 'student',
      email: 'unpaid@example.com',
    }),
    tokenAdapter.signAccessToken({
      sub: seed.expiredStudentId,
      role: 'student',
      email: 'expired@example.com',
    }),
  ]);

  let currentNow = INITIAL_NOW;
  let customDispatch: ((job: HlsWorkerPayload) => Promise<void>) | undefined;
  let dispatchedJobs: readonly DispatchedRecord[] = [];

  const hlsDispatcher: HlsDispatcher = {
    dispatch: async (job: HlsWorkerPayload): Promise<void> => {
      const uploadedBytes = readFileSync(job.tempFilePath);
      dispatchedJobs = [...dispatchedJobs, { job, uploadedBytes }];
      if (customDispatch !== undefined) {
        await customDispatch(job);
      }
    },
  };

  const withUoW = createUnitOfWork(dbPath, {
    lessons: createLessonsRepository,
  });

  const authMiddlewares = createAuthMiddlewares(tokenAdapter);
  const router: Router = registerLessonsRoutes(createRouter(), {
    withUoW,
    storage,
    hlsDispatcher,
    dbPath,
    ffmpegPath: '/usr/bin/ffmpeg',
    ffprobePath: '/usr/bin/ffprobe',
    maxVideoUploadBytes: options?.maxVideoUploadBytes ?? 5 * 1024 * 1024,
    optionalAuth: authMiddlewares.optionalAuth,
    requireAuth: authMiddlewares.requireAuth,
    requireAdmin: authMiddlewares.requireAdmin,
    now: (): string => currentNow,
  });

  const server = http.createServer(createRequestListener(router));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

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

  const seedHlsFiles = async (
    lessonId: number,
    files: Readonly<Record<string, Buffer | string>>,
  ): Promise<string> => {
    const dir = await storage.ensureLessonVideoDir(lessonId);
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(dir, name), content);
    }
    return dir;
  };

  return {
    baseUrl,
    dbPath,
    storagePath,
    storage,
    seed,
    tokens: {
      admin: adminToken,
      paidStudent: paidToken,
      unpaidStudent: unpaidToken,
      expiredStudent: expiredToken,
    },
    getDispatchedJobs: (): readonly DispatchedRecord[] => dispatchedJobs,
    setDispatcherImpl: (fn): void => {
      customDispatch = fn;
    },
    setVideoState,
    seedHlsFiles,
    setClock: (iso: string): void => {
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

describe('lessons module - Stage 2 HLS streaming, access control & video upload (HTTP + SQLite)', () => {
  it('enforces access control on GET /lessons/:slug (free, paid, unpublished, expired, admin)', async () => {
    const app = await setupTestApp();
    try {
      // Anonymous visitor CAN access published free lesson
      const anonFreeRes = await fetch(`${app.baseUrl}/lessons/free-published`);
      assert.equal(anonFreeRes.status, 200);
      const freeLesson = (await anonFreeRes.json()) as LessonWithCourseDto;
      assert.equal(freeLesson.id, app.seed.freePublishedLessonId);
      assert.equal(freeLesson.courseId, app.seed.courseId);
      assert.equal(freeLesson.isFree, true);
      assert.equal(freeLesson.contentBlocks.length, 1);

      // Anonymous visitor gets 404 on unpublished lessons (free or paid)
      const anonUnpubFree = await fetch(`${app.baseUrl}/lessons/unpublished-free`);
      assert.equal(anonUnpubFree.status, 404);
      const anonUnpubPaid = await fetch(`${app.baseUrl}/lessons/unpublished-paid`);
      assert.equal(anonUnpubPaid.status, 404);

      // Student (even with active plan) gets 404 on unpublished lesson
      const paidUnpub = await fetch(`${app.baseUrl}/lessons/unpublished-paid`, {
        headers: { Authorization: `Bearer ${app.tokens.paidStudent}` },
      });
      assert.equal(paidUnpub.status, 404);

      // Admin CAN access unpublished paid lesson without any plan
      const adminUnpub = await fetch(`${app.baseUrl}/lessons/unpublished-paid`, {
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(adminUnpub.status, 200);
      const adminLesson = (await adminUnpub.json()) as LessonWithCourseDto;
      assert.equal(adminLesson.id, app.seed.unpublishedPaidLessonId);
      assert.equal(adminLesson.published, false);

      // Anonymous visitor gets 401 on published paid lesson
      const anonPaid = await fetch(`${app.baseUrl}/lessons/paid-published`);
      assert.equal(anonPaid.status, 401);
      assert.equal(((await anonPaid.json()) as ErrorPayload).error.code, 'UNAUTHORIZED');

      // Authenticated student without plan gets 403 on published paid lesson
      const unpaidPaid = await fetch(`${app.baseUrl}/lessons/paid-published`, {
        headers: { Authorization: `Bearer ${app.tokens.unpaidStudent}` },
      });
      assert.equal(unpaidPaid.status, 403);
      assert.equal(((await unpaidPaid.json()) as ErrorPayload).error.code, 'FORBIDDEN');

      // Authenticated student with expired plan gets 403 on published paid lesson
      const expiredPaid = await fetch(`${app.baseUrl}/lessons/paid-published`, {
        headers: { Authorization: `Bearer ${app.tokens.expiredStudent}` },
      });
      assert.equal(expiredPaid.status, 403);

      // Authenticated student with active plan for course A gets 403 on course B paid lesson
      const wrongCourse = await fetch(`${app.baseUrl}/lessons/other-course-paid`, {
        headers: { Authorization: `Bearer ${app.tokens.paidStudent}` },
      });
      assert.equal(wrongCourse.status, 403);

      // Authenticated student with active plan gets 200 on paid lesson (Bearer and HttpOnly cookie)
      const paidRes = await fetch(`${app.baseUrl}/lessons/paid-published`, {
        headers: { Authorization: `Bearer ${app.tokens.paidStudent}` },
      });
      assert.equal(paidRes.status, 200);
      assert.equal(((await paidRes.json()) as LessonWithCourseDto).id, app.seed.paidPublishedLessonId);

      const cookieRes = await fetch(`${app.baseUrl}/lessons/paid-published`, {
        headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${app.tokens.paidStudent}` },
      });
      assert.equal(cookieRes.status, 200);

      // Clock advancing past plan expiration revokes access (403)
      app.setClock('2026-08-01T12:00:00.000-03:00');
      const expiredAfterClockRes = await fetch(`${app.baseUrl}/lessons/paid-published`, {
        headers: { Authorization: `Bearer ${app.tokens.paidStudent}` },
      });
      assert.equal(expiredAfterClockRes.status, 403);

      // Non-existent lesson returns 404
      const missingRes = await fetch(`${app.baseUrl}/lessons/non-existent-slug`, {
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(missingRes.status, 404);
    } finally {
      await app.close();
    }
  });

  it('streams HLS playlists and segments with correct MIME types, HTTP Range 206 support, access checks, and path traversal protection', async () => {
    const app = await setupTestApp();
    try {
      const playlistBody = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000\n720p.m3u8\n';
      const segmentBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');

      await app.seedHlsFiles(app.seed.freePublishedLessonId, {
        'master.m3u8': playlistBody,
        '720p_000.ts': segmentBytes,
      });
      app.setVideoState(app.seed.freePublishedLessonId, 'ready', 120);

      await app.seedHlsFiles(app.seed.paidPublishedLessonId, {
        'master.m3u8': playlistBody,
      });
      app.setVideoState(app.seed.paidPublishedLessonId, 'ready', 90);

      await app.seedHlsFiles(app.seed.unpublishedPaidLessonId, {
        'master.m3u8': playlistBody,
      });
      app.setVideoState(app.seed.unpublishedPaidLessonId, 'ready', 60);

      // Anonymous visitor streams free published .m3u8 with correct MIME type
      const m3u8Res = await fetch(`${app.baseUrl}/lessons/free-published/stream/master.m3u8`);
      assert.equal(m3u8Res.status, 200);
      assert.equal(m3u8Res.headers.get('content-type'), 'application/vnd.apple.mpegurl');
      assert.equal(m3u8Res.headers.get('accept-ranges'), 'bytes');
      assert.equal(m3u8Res.headers.get('content-length'), String(Buffer.byteLength(playlistBody)));
      assert.equal(await m3u8Res.text(), playlistBody);

      // Anonymous visitor streams .ts full content
      const tsFullRes = await fetch(`${app.baseUrl}/lessons/free-published/stream/720p_000.ts`);
      assert.equal(tsFullRes.status, 200);
      assert.equal(tsFullRes.headers.get('content-type'), 'video/mp2t');
      assert.equal(tsFullRes.headers.get('accept-ranges'), 'bytes');
      assert.deepEqual(Buffer.from(await tsFullRes.arrayBuffer()), segmentBytes);

      // HTTP Range: bytes=0-9 -> 206 Partial Content
      const rangeRes = await fetch(`${app.baseUrl}/lessons/free-published/stream/720p_000.ts`, {
        headers: { Range: 'bytes=0-9' },
      });
      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.headers.get('content-type'), 'video/mp2t');
      assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
      assert.equal(rangeRes.headers.get('content-length'), '10');
      assert.equal(
        rangeRes.headers.get('content-range'),
        `bytes 0-9/${segmentBytes.length}`,
      );
      assert.equal(await rangeRes.text(), '0123456789');

      // HTTP Range: open-ended bytes=26- -> 206 Partial Content
      const openRangeRes = await fetch(`${app.baseUrl}/lessons/free-published/stream/720p_000.ts`, {
        headers: { Range: 'bytes=26-' },
      });
      assert.equal(openRangeRes.status, 206);
      assert.equal(openRangeRes.headers.get('content-length'), '10');
      assert.equal(
        openRangeRes.headers.get('content-range'),
        `bytes 26-${segmentBytes.length - 1}/${segmentBytes.length}`,
      );
      assert.equal(await openRangeRes.text(), 'QRSTUVWXYZ');

      // HTTP Range: suffix bytes=-5 -> 206 Partial Content
      const suffixRangeRes = await fetch(
        `${app.baseUrl}/lessons/free-published/stream/720p_000.ts`,
        { headers: { Range: 'bytes=-5' } },
      );
      assert.equal(suffixRangeRes.status, 206);
      assert.equal(suffixRangeRes.headers.get('content-length'), '5');
      assert.equal(await suffixRangeRes.text(), 'VWXYZ');

      // Out-of-bounds Range -> 416 Range Not Satisfiable
      const oobRangeRes = await fetch(`${app.baseUrl}/lessons/free-published/stream/720p_000.ts`, {
        headers: { Range: `bytes=${segmentBytes.length + 10}-${segmentBytes.length + 20}` },
      });
      assert.equal(oobRangeRes.status, 416);
      assert.equal(oobRangeRes.headers.get('content-range'), `bytes */${segmentBytes.length}`);

      // Paid lesson stream access checks: 401 anon, 403 no plan, 200 active plan (cookie)
      const paidAnonStream = await fetch(
        `${app.baseUrl}/lessons/paid-published/stream/master.m3u8`,
      );
      assert.equal(paidAnonStream.status, 401);

      const paidNoPlanStream = await fetch(
        `${app.baseUrl}/lessons/paid-published/stream/master.m3u8`,
        { headers: { Authorization: `Bearer ${app.tokens.unpaidStudent}` } },
      );
      assert.equal(paidNoPlanStream.status, 403);

      const paidActiveStream = await fetch(
        `${app.baseUrl}/lessons/paid-published/stream/master.m3u8`,
        { headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${app.tokens.paidStudent}` } },
      );
      assert.equal(paidActiveStream.status, 200);

      // Unpublished lesson stream: 404 for student, 200 for admin
      const unpubStudentStream = await fetch(
        `${app.baseUrl}/lessons/unpublished-paid/stream/master.m3u8`,
        { headers: { Authorization: `Bearer ${app.tokens.paidStudent}` } },
      );
      assert.equal(unpubStudentStream.status, 404);

      const unpubAdminStream = await fetch(
        `${app.baseUrl}/lessons/unpublished-paid/stream/master.m3u8`,
        { headers: { Authorization: `Bearer ${app.tokens.admin}` } },
      );
      assert.equal(unpubAdminStream.status, 200);

      // Path traversal rejection (400) & missing file (404)
      const traversalRes = await fetch(
        `${app.baseUrl}/lessons/free-published/stream/..%2F..%2Fetc%2Fpasswd`,
      );
      assert.equal(traversalRes.status, 400);

      const dotFileRes = await fetch(`${app.baseUrl}/lessons/free-published/stream/.hidden`);
      assert.equal(dotFileRes.status, 400);

      const missingFileRes = await fetch(
        `${app.baseUrl}/lessons/free-published/stream/missing.ts`,
      );
      assert.equal(missingFileRes.status, 404);

      // Video status not ready -> 409; video status null -> 404
      app.setVideoState(app.seed.freePublishedLessonId, 'processing', null);
      const processingStream = await fetch(
        `${app.baseUrl}/lessons/free-published/stream/master.m3u8`,
      );
      assert.equal(processingStream.status, 409);

      app.setVideoState(app.seed.freePublishedLessonId, null, null);
      const nullStream = await fetch(
        `${app.baseUrl}/lessons/free-published/stream/master.m3u8`,
      );
      assert.equal(nullStream.status, 404);
    } finally {
      await app.close();
    }
  });

  it('uploads video via multipart/form-data (POST /lessons/:lesson_id/video), polls status, processes HLS job, and deletes video', async () => {
    const app = await setupTestApp();
    try {
      const lessonId = app.seed.paidPublishedLessonId;
      const oldVideoDir = await app.storage.ensureLessonVideoDir(lessonId);
      writeFileSync(join(oldVideoDir, 'stale.ts'), 'old-segment');

      const boundary = '----LessonsHlsUploadBoundary123';
      const fakeVideoBytes = Buffer.from('FAKE_MP4_BINARY_STREAM_DATA_FOR_TRANSCODE');
      const multipartBody = buildMultipartPayload(
        boundary,
        'video',
        'lecture.mp4',
        'video/mp4',
        fakeVideoBytes,
      );

      // Upload requires admin auth
      const unauthUpload = await fetch(`${app.baseUrl}/lessons/${lessonId}/video`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body: multipartBody,
      });
      assert.equal(unauthUpload.status, 401);

      const studentUpload = await fetch(`${app.baseUrl}/lessons/${lessonId}/video`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${app.tokens.paidStudent}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: multipartBody,
      });
      assert.equal(studentUpload.status, 403);

      // Admin upload succeeds with 202 Accepted and video_status = 'pending'
      const uploadRes = await fetch(`${app.baseUrl}/lessons/${lessonId}/video`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${app.tokens.admin}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: multipartBody,
      });
      assert.equal(uploadRes.status, 202);
      const uploadJson = (await uploadRes.json()) as UploadLessonVideoResultDto;
      assert.equal(uploadJson.lessonId, lessonId);
      assert.equal(uploadJson.videoStatus, 'pending');

      // Stale HLS files were wiped before creating output dir
      assert.equal(existsSync(join(oldVideoDir, 'stale.ts')), false);
      assert.equal(existsSync(oldVideoDir), true);

      // Dispatcher received exact payload and uploaded bytes
      const dispatched = app.getDispatchedJobs();
      assert.equal(dispatched.length, 1);
      const firstDispatch = dispatched[0];
      assert.notEqual(firstDispatch, undefined);
      if (firstDispatch !== undefined) {
        assert.equal(firstDispatch.job.lessonId, lessonId);
        assert.equal(firstDispatch.job.outputDir, oldVideoDir);
        assert.equal(firstDispatch.job.dbPath, app.dbPath);
        assert.deepEqual(firstDispatch.uploadedBytes, fakeVideoBytes);
      }

      // Status endpoint returns 'pending'
      const pendingStatusRes = await fetch(`${app.baseUrl}/lessons/${lessonId}/video/status`, {
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(pendingStatusRes.status, 200);
      const pendingStatus = (await pendingStatusRes.json()) as LessonVideoStatusDto;
      assert.deepEqual(pendingStatus, {
        lessonId,
        videoStatus: 'pending',
        videoDuration: null,
      });

      // Simulate HLS worker completing with a mocked VideoTranscoderAdapter
      if (firstDispatch !== undefined) {
        const mockTranscoder: VideoTranscoderAdapter = {
          transcodeToHls: ({ outputDir }) => {
            writeFileSync(
              join(outputDir, 'master.m3u8'),
              '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1500000\n720p.m3u8\n',
            );
            writeFileSync(join(outputDir, '720p_000.ts'), Buffer.from('SEGMENT_BYTES'));
            return Promise.resolve({
              masterPlaylistPath: join(outputDir, 'master.m3u8'),
              durationSeconds: 185,
            });
          },
        };
        await processHlsJob(firstDispatch.job, {
          createTranscoder: () => mockTranscoder,
        });
        // Temp upload file removed by worker
        assert.equal(existsSync(firstDispatch.job.tempFilePath), false);
      }

      // Status endpoint now returns 'ready' + duration 185
      const readyStatusRes = await fetch(`${app.baseUrl}/lessons/${lessonId}/video/status`, {
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(readyStatusRes.status, 200);
      assert.deepEqual(await readyStatusRes.json(), {
        lessonId,
        videoStatus: 'ready',
        videoDuration: 185,
      });

      // Paid student can now stream the generated HLS master.m3u8
      const streamRes = await fetch(`${app.baseUrl}/lessons/paid-published/stream/master.m3u8`, {
        headers: { Authorization: `Bearer ${app.tokens.paidStudent}` },
      });
      assert.equal(streamRes.status, 200);
      assert.match(await streamRes.text(), /720p\.m3u8/);

      // Rejects upload & delete with 409 Conflict when video_status === 'processing'
      app.setVideoState(lessonId, 'processing', null);
      const tmpDirPath = join(app.storagePath, 'tmp');
      const tmpBefore = readdirSync(tmpDirPath);

      const processingUpload = await fetch(`${app.baseUrl}/lessons/${lessonId}/video`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${app.tokens.admin}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: multipartBody,
      });
      assert.equal(processingUpload.status, 409);
      // Temp file must have been cleaned up after 409 rejection
      assert.deepEqual(readdirSync(tmpDirPath), tmpBefore);

      const processingDelete = await fetch(`${app.baseUrl}/lessons/${lessonId}/video`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(processingDelete.status, 409);

      // Reset to ready and delete video -> 204, files removed, video_status & video_duration = null
      app.setVideoState(lessonId, 'ready', 185);
      const deleteRes = await fetch(`${app.baseUrl}/lessons/${lessonId}/video`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(deleteRes.status, 204);
      assert.equal(await deleteRes.text(), '');
      assert.equal(existsSync(oldVideoDir), false);

      const clearedStatusRes = await fetch(`${app.baseUrl}/lessons/${lessonId}/video/status`, {
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(clearedStatusRes.status, 200);
      assert.deepEqual(await clearedStatusRes.json(), {
        lessonId,
        videoStatus: null,
        videoDuration: null,
      });
    } finally {
      await app.close();
    }
  });

  it('handles upload failures cleanly (404 missing lesson, dispatch failure marks failed & cleans temp file, auth on status/delete)', async () => {
    const app = await setupTestApp();
    try {
      const boundary = '----LessonsFailureBoundary456';
      const payload = buildMultipartPayload(
        boundary,
        'video',
        'clip.mp4',
        'video/mp4',
        Buffer.from('VIDEO_DATA'),
      );
      const tmpDirPath = join(app.storagePath, 'tmp');

      // 404 on missing lesson upload & removes temp file
      const missingUpload = await fetch(`${app.baseUrl}/lessons/9999/video`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${app.tokens.admin}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: payload,
      });
      assert.equal(missingUpload.status, 404);
      assert.deepEqual(readdirSync(tmpDirPath), []);

      // Dispatch failure sets video_status = 'failed' and removes temp file
      app.setDispatcherImpl(() => Promise.reject(new Error('Worker spawn failed')));

      const failedDispatchRes = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/video`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${app.tokens.admin}`,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
          },
          body: payload,
        },
      );
      assert.equal(failedDispatchRes.status, 500);
      assert.deepEqual(readdirSync(tmpDirPath), []);

      const statusAfterFail = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/video/status`,
        { headers: { Authorization: `Bearer ${app.tokens.admin}` } },
      );
      assert.equal(statusAfterFail.status, 200);
      assert.deepEqual(await statusAfterFail.json(), {
        lessonId: app.seed.freePublishedLessonId,
        videoStatus: 'failed',
        videoDuration: null,
      });

      // Auth & 404 checks on GET /video/status and DELETE /video
      const unauthStatus = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/video/status`,
      );
      assert.equal(unauthStatus.status, 401);

      const studentStatus = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/video/status`,
        { headers: { Authorization: `Bearer ${app.tokens.paidStudent}` } },
      );
      assert.equal(studentStatus.status, 403);

      const missingStatus = await fetch(`${app.baseUrl}/lessons/9999/video/status`, {
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(missingStatus.status, 404);

      const invalidStatusId = await fetch(`${app.baseUrl}/lessons/not-an-id/video/status`, {
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(invalidStatusId.status, 400);

      const unauthDelete = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/video`,
        { method: 'DELETE' },
      );
      assert.equal(unauthDelete.status, 401);

      const studentDelete = await fetch(
        `${app.baseUrl}/lessons/${app.seed.freePublishedLessonId}/video`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${app.tokens.paidStudent}` },
        },
      );
      assert.equal(studentDelete.status, 403);

      const missingDelete = await fetch(`${app.baseUrl}/lessons/9999/video`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${app.tokens.admin}` },
      });
      assert.equal(missingDelete.status, 404);
    } finally {
      await app.close();
    }
  });
});
