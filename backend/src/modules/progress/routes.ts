import {
  del,
  get,
  patch,
  post,
  type RouteMiddleware,
  type Router,
} from '../../core/router/router.ts';
import type { ProgressAuthState } from './dtos.ts';
import {
  courseProgressSlugParamSchema,
  lessonIdParamSchema,
  updateWatchedSecondsBodySchema,
} from './schemas.ts';
import { createCompleteLessonUseCase } from './use-cases/complete-lesson.ts';
import { createGetCourseProgressUseCase } from './use-cases/get-course-progress.ts';
import type { ProgressUnitOfWork } from './use-cases/types.ts';
import { createUncompleteLessonUseCase } from './use-cases/uncomplete-lesson.ts';
import { createUpdateLessonProgressUseCase } from './use-cases/update-lesson-progress.ts';

export interface ProgressRoutesDeps<TState extends ProgressAuthState = ProgressAuthState> {
  readonly withUoW: ProgressUnitOfWork;
  readonly requireAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly now?: () => string;
}

/**
 * Registers all student progress HTTP routes on the given immutable Router
 * without coupling to the `auth` module.
 */
export const registerProgressRoutes = <TState extends ProgressAuthState = ProgressAuthState>(
  router: Router,
  deps: ProgressRoutesDeps<TState>,
): Router => {
  const nowExtra = deps.now !== undefined ? { now: deps.now } : {};
  const getCourseProgress = createGetCourseProgressUseCase({ withUoW: deps.withUoW });
  const updateLessonProgress = createUpdateLessonProgressUseCase({
    withUoW: deps.withUoW,
    ...nowExtra,
  });
  const completeLesson = createCompleteLessonUseCase({
    withUoW: deps.withUoW,
    ...nowExtra,
  });
  const uncompleteLesson = createUncompleteLessonUseCase({
    withUoW: deps.withUoW,
    ...nowExtra,
  });

  // Share the `:slug` param name with GET /courses/:slug on the GET Radix tree.
  const withGetCourseProgress = (current: Router): Router =>
    get<typeof courseProgressSlugParamSchema, undefined, undefined, TState>(
      current,
      '/courses/:slug/progress',
      {
        paramsSchema: courseProgressSlugParamSchema,
        middlewares: [deps.requireAuth],
        handler: async (ctx) => {
          const progress = await getCourseProgress({
            userId: ctx.state.auth.userId,
            courseId: ctx.params.slug,
          });
          return { status: 200, body: progress };
        },
      },
    );

  const withUpdateLessonProgress = (current: Router): Router =>
    patch<typeof lessonIdParamSchema, undefined, typeof updateWatchedSecondsBodySchema, TState>(
      current,
      '/lessons/:lesson_id/progress',
      {
        paramsSchema: lessonIdParamSchema,
        bodySchema: updateWatchedSecondsBodySchema,
        middlewares: [deps.requireAuth],
        handler: async (ctx) => {
          const updated = await updateLessonProgress({
            userId: ctx.state.auth.userId,
            role: ctx.state.auth.role,
            lessonId: ctx.params.lesson_id,
            watchedSeconds: ctx.body.watched_seconds,
          });
          return { status: 200, body: updated };
        },
      },
    );

  const withCompleteLesson = (current: Router): Router =>
    post<typeof lessonIdParamSchema, undefined, undefined, TState>(
      current,
      '/lessons/:lesson_id/complete',
      {
        paramsSchema: lessonIdParamSchema,
        middlewares: [deps.requireAuth],
        handler: async (ctx) => {
          const updated = await completeLesson({
            userId: ctx.state.auth.userId,
            role: ctx.state.auth.role,
            lessonId: ctx.params.lesson_id,
          });
          return { status: 200, body: updated };
        },
      },
    );

  const withUncompleteLesson = (current: Router): Router =>
    del<typeof lessonIdParamSchema, undefined, undefined, TState>(
      current,
      '/lessons/:lesson_id/complete',
      {
        paramsSchema: lessonIdParamSchema,
        middlewares: [deps.requireAuth],
        handler: async (ctx) => {
          const updated = await uncompleteLesson({
            userId: ctx.state.auth.userId,
            role: ctx.state.auth.role,
            lessonId: ctx.params.lesson_id,
          });
          return { status: 200, body: updated };
        },
      },
    );

  const registrations: readonly ((current: Router) => Router)[] = [
    withGetCourseProgress,
    withUpdateLessonProgress,
    withCompleteLesson,
    withUncompleteLesson,
  ];

  return registrations.reduce((currentRouter, register) => register(currentRouter), router);
};
