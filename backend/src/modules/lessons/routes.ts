import type { ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import type { HlsDispatcher } from '../../adapters/hls-dispatcher.ts';
import type { StorageAdapter } from '../../adapters/storage.ts';
import { parseMultipartVideoUpload } from '../../core/http/multipart.ts';
import {
  del,
  get,
  patch,
  post,
  type RouteMiddleware,
  type Router,
  type RouteState,
} from '../../core/router/router.ts';
import type {
  CreateLessonInputDto,
  LessonAuthUser,
  UpdateLessonPatchDto,
} from './dtos.ts';
import {
  bulkPublishLessonsBodySchema,
  createLessonBodySchema,
  lessonIdParamSchema,
  lessonSlugParamSchema,
  lessonStatusSlugParamSchema,
  lessonStreamParamsSchema,
  moduleIdParamSchema,
  reorderLessonsBodySchema,
  updateLessonBodySchema,
} from './schemas.ts';
import { createBulkPublishLessonsUseCase } from './use-cases/bulk-publish-lessons.ts';
import { createCreateLessonUseCase } from './use-cases/create-lesson.ts';
import { createDeleteLessonVideoUseCase } from './use-cases/delete-lesson-video.ts';
import { createDeleteLessonUseCase } from './use-cases/delete-lesson.ts';
import { createGetLessonBySlugUseCase } from './use-cases/get-lesson-by-slug.ts';
import { createGetLessonVideoStatusUseCase } from './use-cases/get-lesson-video-status.ts';
import { createReorderLessonsUseCase } from './use-cases/reorder-lessons.ts';
import { createStreamLessonVideoUseCase } from './use-cases/stream-lesson-video.ts';
import type { LessonsUnitOfWork } from './use-cases/types.ts';
import { createUpdateLessonUseCase } from './use-cases/update-lesson.ts';
import { createUploadLessonVideoUseCase } from './use-cases/upload-lesson-video.ts';

export interface LessonsCrudRoutesDeps<TState = RouteState> {
  readonly withUoW: LessonsUnitOfWork;
  readonly storage: Pick<StorageAdapter, 'deleteLessonVideos'>;
  readonly requireAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly requireAdmin: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly now?: () => string;
}

export interface LessonsRoutesDeps<TState = RouteState> extends LessonsCrudRoutesDeps<TState> {
  readonly storage: Pick<
    StorageAdapter,
    | 'createTempUploadPath'
    | 'ensureLessonVideoDir'
    | 'statLessonVideoFile'
    | 'openLessonVideoReadStream'
    | 'deleteLessonVideos'
    | 'deleteFileIfExists'
  >;
  readonly hlsDispatcher: HlsDispatcher;
  readonly dbPath: string;
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
  readonly maxVideoUploadBytes: number;
  readonly optionalAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
}

const extractAuthUser = (state: unknown): LessonAuthUser | undefined => {
  if (typeof state !== 'object' || state === null || !('auth' in state)) {
    return undefined;
  }
  const candidate = (state as { readonly auth?: unknown }).auth;
  if (typeof candidate !== 'object' || candidate === null) {
    return undefined;
  }
  const userId = (candidate as { readonly userId?: unknown }).userId;
  const role = (candidate as { readonly role?: unknown }).role;
  if (typeof userId !== 'number' || typeof role !== 'string') {
    return undefined;
  }
  return Object.freeze({ userId, role });
};

const streamToResponse = async (
  res: ServerResponse,
  stream: NodeJS.ReadableStream,
  statusCode: number,
  headers: Readonly<Record<string, string>>,
): Promise<void> => {
  res.statusCode = statusCode;
  Object.entries(headers).forEach(([key, value]: readonly [string, string]): void => {
    res.setHeader(key, value);
  });

  try {
    await pipeline(stream, res);
  } catch (error: unknown) {
    if (res.destroyed || res.closed) {
      return;
    }
    throw error;
  }
};

/**
 * Registers all Stage 1 Lesson CRUD, content-block, reorder, and batch-publish
 * HTTP endpoints onto the immutable Router without coupling to the `auth` module.
 */
export const registerLessonsCrudRoutes = <TState = RouteState>(
  router: Router,
  deps: LessonsCrudRoutesDeps<TState>,
): Router => {
  const nowExtra = deps.now !== undefined ? { now: deps.now } : {};
  const createLesson = createCreateLessonUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const updateLesson = createUpdateLessonUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const bulkPublishLessons = createBulkPublishLessonsUseCase({
    withUoW: deps.withUoW,
    ...nowExtra,
  });
  const reorderLessons = createReorderLessonsUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const deleteLesson = createDeleteLessonUseCase({
    withUoW: deps.withUoW,
    storage: deps.storage,
  });

  const adminMiddlewares: readonly RouteMiddleware<unknown, unknown, unknown, TState>[] =
    Object.freeze([deps.requireAuth, deps.requireAdmin]);

  const withCreateLesson = (current: Router): Router =>
    post<typeof moduleIdParamSchema, undefined, typeof createLessonBodySchema, TState>(
      current,
      '/modules/:module_id/lessons',
      {
        paramsSchema: moduleIdParamSchema,
        bodySchema: createLessonBodySchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          const input: CreateLessonInputDto = Object.freeze({
            moduleId: ctx.params.module_id,
            title: ctx.body.title,
            slug: ctx.body.slug,
            description: ctx.body.description,
            difficulty: ctx.body.difficulty,
            contentBlocks: ctx.body.content_blocks,
            readingDuration: ctx.body.reading_duration,
            isFree: ctx.body.is_free,
            published: ctx.body.published,
            ...(ctx.body.order !== undefined ? { order: ctx.body.order } : {}),
          });
          const created = await createLesson(input);
          return { status: 201, body: created };
        },
      },
    );

  // Register static /lessons/bulk-publish before parameterized /lessons/:lesson_id
  const withBulkPublish = (current: Router): Router =>
    patch<undefined, undefined, typeof bulkPublishLessonsBodySchema, TState>(
      current,
      '/lessons/bulk-publish',
      {
        bodySchema: bulkPublishLessonsBodySchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          const result = await bulkPublishLessons({
            lessonIds: ctx.body.lesson_ids,
            published: ctx.body.published,
          });
          return { status: 200, body: result };
        },
      },
    );

  const withUpdateLesson = (current: Router): Router =>
    patch<typeof lessonIdParamSchema, undefined, typeof updateLessonBodySchema, TState>(
      current,
      '/lessons/:lesson_id',
      {
        paramsSchema: lessonIdParamSchema,
        bodySchema: updateLessonBodySchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          const patchDto: UpdateLessonPatchDto = Object.freeze({
            ...(ctx.body.title !== undefined ? { title: ctx.body.title } : {}),
            ...(ctx.body.slug !== undefined ? { slug: ctx.body.slug } : {}),
            ...(ctx.body.description !== undefined ? { description: ctx.body.description } : {}),
            ...(ctx.body.difficulty !== undefined ? { difficulty: ctx.body.difficulty } : {}),
            ...(ctx.body.content_blocks !== undefined
              ? { contentBlocks: ctx.body.content_blocks }
              : {}),
            ...(ctx.body.reading_duration !== undefined
              ? { readingDuration: ctx.body.reading_duration }
              : {}),
            ...(ctx.body.is_free !== undefined ? { isFree: ctx.body.is_free } : {}),
            ...(ctx.body.published !== undefined ? { published: ctx.body.published } : {}),
            ...(ctx.body.module_id !== undefined ? { moduleId: ctx.body.module_id } : {}),
          });
          const updated = await updateLesson({
            lessonId: ctx.params.lesson_id,
            patch: patchDto,
          });
          return { status: 200, body: updated };
        },
      },
    );

  const withReorderLessons = (current: Router): Router =>
    patch<typeof moduleIdParamSchema, undefined, typeof reorderLessonsBodySchema, TState>(
      current,
      '/modules/:module_id/lessons/reorder',
      {
        paramsSchema: moduleIdParamSchema,
        bodySchema: reorderLessonsBodySchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          const result = await reorderLessons({
            moduleId: ctx.params.module_id,
            lessonIds: ctx.body.lesson_ids,
          });
          return { status: 200, body: result };
        },
      },
    );

  const withDeleteLesson = (current: Router): Router =>
    del<typeof lessonIdParamSchema, undefined, undefined, TState>(
      current,
      '/lessons/:lesson_id',
      {
        paramsSchema: lessonIdParamSchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          await deleteLesson(ctx.params.lesson_id);
          return { status: 204 };
        },
      },
    );

  const registrations: readonly ((current: Router) => Router)[] = [
    withCreateLesson,
    withBulkPublish,
    withUpdateLesson,
    withReorderLessons,
    withDeleteLesson,
  ];

  return registrations.reduce((currentRouter, register) => register(currentRouter), router);
};

/**
 * Registers all Stage 1 CRUD routes and Stage 2 HLS streaming, access-controlled
 * lesson retrieval, multipart video upload, video status, and video deletion routes.
 */
export const registerLessonsRoutes = <TState = RouteState>(
  router: Router,
  deps: LessonsRoutesDeps<TState>,
): Router => {
  const withCrudRoutes = registerLessonsCrudRoutes(router, deps);

  const nowExtra = deps.now !== undefined ? { now: deps.now } : {};
  const getLessonBySlug = createGetLessonBySlugUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const streamLessonVideo = createStreamLessonVideoUseCase({
    withUoW: deps.withUoW,
    storage: deps.storage,
    ...nowExtra,
  });
  const uploadLessonVideo = createUploadLessonVideoUseCase({
    withUoW: deps.withUoW,
    storage: deps.storage,
    hlsDispatcher: deps.hlsDispatcher,
    dbPath: deps.dbPath,
    ffmpegPath: deps.ffmpegPath,
    ffprobePath: deps.ffprobePath,
    ...nowExtra,
  });
  const getLessonVideoStatus = createGetLessonVideoStatusUseCase({ withUoW: deps.withUoW });
  const deleteLessonVideo = createDeleteLessonVideoUseCase({
    withUoW: deps.withUoW,
    storage: deps.storage,
    ...nowExtra,
  });

  const adminMiddlewares: readonly RouteMiddleware<unknown, unknown, unknown, TState>[] =
    Object.freeze([deps.requireAuth, deps.requireAdmin]);

  // Share the `:slug` param name with GET /lessons/:slug on the GET Radix tree
  // so static suffixes `/video/status` and `/stream/:file` match without parameter conflicts.
  const withGetLessonVideoStatus = (current: Router): Router =>
    get<typeof lessonStatusSlugParamSchema, undefined, undefined, TState>(
      current,
      '/lessons/:slug/video/status',
      {
        paramsSchema: lessonStatusSlugParamSchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          const status = await getLessonVideoStatus(ctx.params.slug);
          return { status: 200, body: status };
        },
      },
    );

  const withStreamLessonVideo = (current: Router): Router =>
    get<typeof lessonStreamParamsSchema, undefined, undefined, TState>(
      current,
      '/lessons/:slug/stream/:file',
      {
        paramsSchema: lessonStreamParamsSchema,
        middlewares: [deps.optionalAuth],
        handler: async (ctx) => {
          const result = await streamLessonVideo({
            slug: ctx.params.slug,
            file: ctx.params.file,
            rangeHeader: ctx.request.headers.range,
            auth: extractAuthUser(ctx.state),
          });

          if (result.kind === 'unsatisfiable') {
            return {
              status: 416,
              headers: {
                'Content-Range': `bytes */${result.size}`,
              },
              body: {
                error: {
                  code: 'RANGE_NOT_SATISFIABLE',
                  message: 'Requested byte range is not satisfiable',
                },
              },
            };
          }

          if (result.kind === 'partial') {
            const stream = deps.storage.openLessonVideoReadStream(result.fullPath, result.range);
            await streamToResponse(ctx.response, stream, 206, {
              'Content-Type': result.contentType,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(result.contentLength),
              'Content-Range': `bytes ${result.range.start}-${result.range.end}/${result.size}`,
            });
            return;
          }

          const stream = deps.storage.openLessonVideoReadStream(result.fullPath);
          await streamToResponse(ctx.response, stream, 200, {
            'Content-Type': result.contentType,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(result.size),
          });
          return;
        },
      },
    );

  const withGetLessonBySlug = (current: Router): Router =>
    get<typeof lessonSlugParamSchema, undefined, undefined, TState>(current, '/lessons/:slug', {
      paramsSchema: lessonSlugParamSchema,
      middlewares: [deps.optionalAuth],
      handler: async (ctx) => {
        const lesson = await getLessonBySlug({
          slug: ctx.params.slug,
          auth: extractAuthUser(ctx.state),
        });
        return { status: 200, body: lesson };
      },
    });

  const withUploadLessonVideo = (current: Router): Router =>
    post<typeof lessonIdParamSchema, undefined, undefined, TState>(
      current,
      '/lessons/:lesson_id/video',
      {
        paramsSchema: lessonIdParamSchema,
        middlewares: adminMiddlewares,
        rawBody: true,
        handler: async (ctx) => {
          const tempFilePath = await deps.storage.createTempUploadPath();
          await parseMultipartVideoUpload(ctx.request, {
            maxBytes: deps.maxVideoUploadBytes,
            tempFilePath,
          });
          const result = await uploadLessonVideo({
            lessonId: ctx.params.lesson_id,
            tempFilePath,
          });
          return { status: 202, body: result };
        },
      },
    );

  const withDeleteLessonVideo = (current: Router): Router =>
    del<typeof lessonIdParamSchema, undefined, undefined, TState>(
      current,
      '/lessons/:lesson_id/video',
      {
        paramsSchema: lessonIdParamSchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          await deleteLessonVideo(ctx.params.lesson_id);
          return { status: 204 };
        },
      },
    );

  const stage2Registrations: readonly ((current: Router) => Router)[] = [
    withGetLessonVideoStatus,
    withStreamLessonVideo,
    withGetLessonBySlug,
    withUploadLessonVideo,
    withDeleteLessonVideo,
  ];

  return stage2Registrations.reduce(
    (currentRouter, register) => register(currentRouter),
    withCrudRoutes,
  );
};
