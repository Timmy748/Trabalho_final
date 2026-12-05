import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createApp, type AppInstance } from '../src/app.ts';
import type { EnvConfig } from '../src/config/env.ts';
import { seedCatalogIfEmpty } from '../src/infra/db/seed-catalog.ts';
import type { AuthResponseDto } from '../src/modules/auth/index.ts';
import type { CategoriesListDto } from '../src/modules/categories/index.ts';
import type { CourseDetailsDto, CoursesListDto } from '../src/modules/courses/index.ts';
import type { LessonWithCourseDto } from '../src/modules/lessons/index.ts';
import type { PlanDetailsDto, PlanDto } from '../src/modules/plans/index.ts';
import type { UserPlanDto, UserWithActivePlanDto } from '../src/modules/users/dtos.ts';

interface AppHarness {
  readonly app: AppInstance;
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
}

const createTestConfig = (tempDir: string): EnvConfig =>
  Object.freeze({
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    dbPath: join(tempDir, 'test.sqlite'),
    storagePath: join(tempDir, 'storage'),
    maxVideoUploadBytes: 50 * 1024 * 1024,
    passwordPepper: 'test-pepper-secret',
    jwtSecret: 'test-jwt-secret-key-32-characters',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 604800,
    cookieSecure: false,
    cookieSameSite: 'Lax',
    corsOrigin: 'http://localhost:5173',
    ffmpegPath: process.env.FFMPEG_PATH ?? '/usr/bin/ffmpeg',
    ffprobePath: process.env.FFPROBE_PATH ?? '/usr/bin/ffprobe',
    adminEmail: 'admin@test.local',
    adminUsername: 'admin_user',
    adminPassword: 'AdminPassword123!',
  });

const startTestApp = async (): Promise<AppHarness> => {
  const tempDir = mkdtempSync(join(tmpdir(), 'courses-wave6-test-'));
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

const buildMultipartBody = (options: {
  readonly boundary: string;
  readonly fieldName: string;
  readonly filename: string;
  readonly contentType: string;
  readonly payload: Buffer;
}): Buffer => {
  const header = Buffer.from(
    `--${options.boundary}\r\n` +
      `Content-Disposition: form-data; name="${options.fieldName}"; filename="${options.filename}"\r\n` +
      `Content-Type: ${options.contentType}\r\n\r\n`,
    'utf8',
  );
  const footer = Buffer.from(`\r\n--${options.boundary}--\r\n`, 'utf8');
  return Buffer.concat([header, options.payload, footer]);
};

const registerStudent = async (
  baseUrl: string,
  email: string,
  username: string,
): Promise<string> => {
  const res = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      username,
      password: 'StudentPassword123!',
    }),
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as AuthResponseDto;
  return body.access_token;
};

describe('media upload/serving, CORS Range headers, self-serve subscribe, and catalog seed', () => {
  it('exposes Range and Content-Range CORS headers', async () => {
    const harness = await startTestApp();
    try {
      const preflightRes = await fetch(`${harness.baseUrl}/plans`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:5173',
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'Range, Authorization',
        },
      });
      assert.equal(preflightRes.status, 204);
      const allowHeaders = preflightRes.headers.get('access-control-allow-headers') ?? '';
      const exposeHeaders = preflightRes.headers.get('access-control-expose-headers') ?? '';
      assert.ok(allowHeaders.includes('Range'));
      assert.ok(exposeHeaders.includes('Content-Range'));
      assert.ok(exposeHeaders.includes('Content-Length'));
      assert.ok(exposeHeaders.includes('Accept-Ranges'));
    } finally {
      await harness.close();
    }
  });

  it('handles POST /uploads/image and GET /assets/:file roundtrip, auth guard, and validation', async () => {
    const harness = await startTestApp();
    try {
      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]);
      const boundary = '----wave6ImageBoundary';
      const validBody = buildMultipartBody({
        boundary,
        fieldName: 'file',
        filename: 'avatar.png',
        contentType: 'image/png',
        payload: pngBytes,
      });

      const unauthRes = await fetch(`${harness.baseUrl}/uploads/image`, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: validBody,
      });
      assert.equal(unauthRes.status, 401);

      const token = await registerStudent(
        harness.baseUrl,
        'imageuser@test.local',
        'image_user',
      );

      const invalidTypeBody = buildMultipartBody({
        boundary,
        fieldName: 'file',
        filename: 'notes.txt',
        contentType: 'text/plain',
        payload: Buffer.from('not an image', 'utf8'),
      });
      const invalidTypeRes = await fetch(`${harness.baseUrl}/uploads/image`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: invalidTypeBody,
      });
      assert.equal(invalidTypeRes.status, 400);

      const uploadRes = await fetch(`${harness.baseUrl}/uploads/image`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: validBody,
      });
      assert.equal(uploadRes.status, 201);
      const uploaded = (await uploadRes.json()) as {
        readonly url: string;
        readonly fileName: string;
      };
      assert.match(uploaded.fileName, /^[0-9a-f-]+\.png$/i);
      assert.equal(uploaded.url, `/assets/${uploaded.fileName}`);

      const assetRes = await fetch(`${harness.baseUrl}${uploaded.url}`);
      assert.equal(assetRes.status, 200);
      assert.equal(assetRes.headers.get('content-type'), 'image/png');
      assert.equal(assetRes.headers.get('content-length'), String(pngBytes.byteLength));
      assert.equal(assetRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');
      const fetchedBytes = Buffer.from(await assetRes.arrayBuffer());
      assert.deepEqual(fetchedBytes, pngBytes);

      const missingAssetRes = await fetch(`${harness.baseUrl}/assets/nonexistent.png`);
      assert.equal(missingAssetRes.status, 404);

      const patchAvatarRes = await fetch(`${harness.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ profile_picture: uploaded.url }),
      });
      assert.equal(patchAvatarRes.status, 200);

      const longDataUrl = `data:image/png;base64,${'A'.repeat(3000)}`;
      const patchLongAvatarRes = await fetch(`${harness.baseUrl}/users/me`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ profile_picture: longDataUrl }),
      });
      assert.equal(patchLongAvatarRes.status, 200);
    } finally {
      await harness.close();
    }
  });

  it('seeds catalog idempotently and supports switching plans via POST /plans/:plan_id/subscribe', async () => {
    const harness = await startTestApp();
    try {
      const firstSeed = await seedCatalogIfEmpty(harness.app.withUoW);
      assert.equal(firstSeed.seeded, true);
      assert.equal(firstSeed.plansCount, 3);
      assert.equal(firstSeed.categoriesCount, 3);
      assert.equal(firstSeed.coursesCount, 3);
      assert.equal(firstSeed.modulesCount, 4);
      assert.equal(firstSeed.lessonsCount, 8);

      const secondSeed = await seedCatalogIfEmpty(harness.app.withUoW);
      assert.equal(secondSeed.seeded, false);

      const plansRes = await fetch(`${harness.baseUrl}/plans`);
      assert.equal(plansRes.status, 200);
      const plans = (await plansRes.json()) as readonly PlanDto[];
      assert.equal(plans.length, 3);
      const basicoPlan = plans.find((plan) => plan.name === 'Basico');
      const vitalicioPlan = plans.find((plan) => plan.name === 'Vitalício');
      const intermediarioPlan = plans.find((plan) => plan.name === 'Intermediario');
      assert.ok(basicoPlan !== undefined);
      assert.ok(vitalicioPlan !== undefined);
      assert.ok(intermediarioPlan !== undefined);
      assert.equal(basicoPlan.value, 497.99);
      assert.equal(vitalicioPlan.value, 1997.99);
      assert.equal(intermediarioPlan.value, 997.99);

      const categoriesRes = await fetch(`${harness.baseUrl}/categories`);
      assert.equal(categoriesRes.status, 200);
      const categoriesBody = (await categoriesRes.json()) as CategoriesListDto;
      assert.deepEqual(
        categoriesBody.categories.map((cat) => cat.name),
        ['design', 'front end', 'web'],
      );

      const coursesRes = await fetch(`${harness.baseUrl}/courses`);
      assert.equal(coursesRes.status, 200);
      const coursesBody = (await coursesRes.json()) as CoursesListDto;
      assert.equal(coursesBody.courses.length, 3);
      assert.deepEqual(
        coursesBody.courses.map((course) => course.slug),
        [
          'formacao-front-end-web-design',
          'ui-design-sistemas-tokens',
          'typescript-funcional-pratica',
        ],
      );

      const course1DetailsRes = await fetch(
        `${harness.baseUrl}/courses/formacao-front-end-web-design`,
      );
      assert.equal(course1DetailsRes.status, 200);
      const course1Details = (await course1DetailsRes.json()) as CourseDetailsDto;
      assert.equal(course1Details.modules.length, 2);
      const course1Lessons = course1Details.modules.flatMap((mod) => mod.lessons);
      assert.equal(course1Lessons.length, 4);
      assert.ok(course1Lessons.some((lesson) => lesson.difficulty === 'fácil'));
      assert.ok(course1Lessons.some((lesson) => lesson.difficulty === 'intermediário'));
      assert.ok(course1Lessons.some((lesson) => lesson.difficulty === 'difícil'));
      assert.ok(course1Lessons.some((lesson) => lesson.isFree));

      const firstLessonRes = await fetch(
        `${harness.baseUrl}/lessons/estrutura-semantica-html5`,
      );
      assert.equal(firstLessonRes.status, 200);
      const firstLesson = (await firstLessonRes.json()) as LessonWithCourseDto;
      assert.ok(firstLesson.contentBlocks.length >= 1);
      assert.ok(firstLesson.contentBlocks.some((block) => block.cite !== undefined));

      const planDetailsRes = await fetch(`${harness.baseUrl}/plans/${basicoPlan.id}`);
      assert.equal(planDetailsRes.status, 200);
      const planDetails = (await planDetailsRes.json()) as PlanDetailsDto;
      assert.equal(planDetails.courses.length, 3);

      const unauthSubRes = await fetch(`${harness.baseUrl}/plans/${basicoPlan.id}/subscribe`, {
        method: 'POST',
      });
      assert.equal(unauthSubRes.status, 401);

      const studentToken = await registerStudent(
        harness.baseUrl,
        'subscriber@test.local',
        'subscriber_user',
      );

      const missingSubRes = await fetch(`${harness.baseUrl}/plans/99999/subscribe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(missingSubRes.status, 404);

      const subVitalicioRes = await fetch(
        `${harness.baseUrl}/plans/${vitalicioPlan.id}/subscribe`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${studentToken}` },
        },
      );
      assert.equal(subVitalicioRes.status, 200);
      const vitalicioSub = (await subVitalicioRes.json()) as UserPlanDto;
      assert.equal(vitalicioSub.plan_id, vitalicioPlan.id);
      assert.equal(vitalicioSub.plan_name, 'Vitalício');
      assert.equal(vitalicioSub.payment_value, 1997.99);
      const vitalicioDurationDays =
        (Date.parse(vitalicioSub.expires_at) - Date.parse(vitalicioSub.created_at)) / 86_400_000;
      assert.ok(vitalicioDurationDays >= 36_499);

      const meAfterVitalicioRes = await fetch(`${harness.baseUrl}/users/me`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(meAfterVitalicioRes.status, 200);
      const meAfterVitalicio = (await meAfterVitalicioRes.json()) as UserWithActivePlanDto;
      if (meAfterVitalicio.active_plan === null) {
        assert.fail('Expected active_plan after subscribing to Vitalício');
      }
      assert.equal(meAfterVitalicio.active_plan.plan_id, vitalicioPlan.id);

      const subBasicoRes = await fetch(`${harness.baseUrl}/plans/${basicoPlan.id}/subscribe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(subBasicoRes.status, 200);
      const basicoSub = (await subBasicoRes.json()) as UserPlanDto;
      assert.equal(basicoSub.plan_id, basicoPlan.id);
      assert.equal(basicoSub.plan_name, 'Basico');
      assert.equal(basicoSub.payment_value, 497.99);
      const basicoDurationDays =
        (Date.parse(basicoSub.expires_at) - Date.parse(basicoSub.created_at)) / 86_400_000;
      assert.ok(basicoDurationDays >= 29 && basicoDurationDays <= 31);

      const meAfterBasicoRes = await fetch(`${harness.baseUrl}/users/me`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(meAfterBasicoRes.status, 200);
      const meAfterBasico = (await meAfterBasicoRes.json()) as UserWithActivePlanDto;
      if (meAfterBasico.active_plan === null) {
        assert.fail('Expected active_plan after subscribing to Basico');
      }
      assert.equal(meAfterBasico.active_plan.plan_id, basicoPlan.id);
      assert.equal(meAfterBasico.active_plan.plan_name, 'Basico');

      const subIntermediarioRes = await fetch(
        `${harness.baseUrl}/plans/${intermediarioPlan.id}/subscribe`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${studentToken}` },
        },
      );
      assert.equal(subIntermediarioRes.status, 200);
      const intermediarioSub = (await subIntermediarioRes.json()) as UserPlanDto;
      assert.equal(intermediarioSub.plan_id, intermediarioPlan.id);

      const meAfterIntermediarioRes = await fetch(`${harness.baseUrl}/users/me`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(meAfterIntermediarioRes.status, 200);
      const meAfterIntermediario = (await meAfterIntermediarioRes.json()) as UserWithActivePlanDto;
      if (meAfterIntermediario.active_plan === null) {
        assert.fail('Expected active_plan after subscribing to Intermediario');
      }
      assert.equal(meAfterIntermediario.active_plan.plan_id, intermediarioPlan.id);
      assert.equal(meAfterIntermediario.active_plan.plan_name, 'Intermediario');
    } finally {
      await harness.close();
    }
  });
});
