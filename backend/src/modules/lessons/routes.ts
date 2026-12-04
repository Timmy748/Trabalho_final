import type { StorageAdapter } from '../../adapters/storage.js';
import {
  del,
  patch,
  post,
  type RouteMiddleware,
  type Router,
  type RouteState,
} from '../../core/router/router.js';
import type { CreateLessonInputDto, UpdateLessonPatchDto } from './dtos.js';
import {
  bulkPublishLessonsBodySchema,
  createLessonBodySchema,
  lessonIdParamSchema,
  moduleIdParamSchema,
  reorderLessonsBodySchema,
  updateLessonBodySchema,
} from './schemas.js';
import { createBulkPublishLessonsUseCase } from './use-cases/bulk-publish-lessons.js';
import { createCreateLessonUseCase } from './use-cases/create-lesson.js';
import { createDeleteLessonUseCase } from './use-cases/delete-lesson.js';
import { createReorderLessonsUseCase } from './use-cases/reorder-lessons.js';
import type { LessonsUnitOfWork } from './use-cases/types.js';
import { createUpdateLessonUseCase } from './use-cases/update-lesson.js';

export interface LessonsCrudRoutesDeps<TState = RouteState> {
  readonly withUoW: LessonsUnitOfWork;
  readonly storage: Pick<StorageAdapter, 'deleteLessonVideos'>;
  readonly requireAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly requireAdmin: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly now?: () => string;
}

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
