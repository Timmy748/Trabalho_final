import {
  del,
  get,
  patch,
  post,
  type RouteMiddleware,
  type Router,
  type RouteState,
} from '../../core/router/router.js';
import type { CoursesListDto } from './dtos.js';
import type { CoursesUnitOfWork } from './repository.js';
import {
  courseIdParamSchema,
  courseSlugParamSchema,
  createCourseBodySchema,
  listCoursesQuerySchema,
  publishCourseLessonsBodySchema,
  updateCourseBodySchema,
} from './schemas.js';
import { createCreateCourseUseCase } from './use-cases/create-course.js';
import { createDeleteCourseUseCase } from './use-cases/delete-course.js';
import { createGetCourseBySlugUseCase } from './use-cases/get-course-by-slug.js';
import { createListCoursesUseCase } from './use-cases/list-courses.js';
import { createPublishCourseLessonsUseCase } from './use-cases/publish-course-lessons.js';
import { createUpdateCourseUseCase } from './use-cases/update-course.js';

export interface CoursesRoutesDeps<TState = RouteState> {
  readonly withUoW: CoursesUnitOfWork;
  readonly requireAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly requireAdmin: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly optionalAuth?: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly now?: () => string;
}

const isAdminState = (state: unknown): boolean => {
  if (typeof state !== 'object' || state === null) {
    return false;
  }
  const auth = (state as { readonly auth?: unknown }).auth;
  if (typeof auth !== 'object' || auth === null) {
    return false;
  }
  return (auth as { readonly role?: unknown }).role === 'admin';
};

/**
 * Registers all `/courses` HTTP endpoints onto the given immutable Router
 * without coupling directly to the `auth` module.
 */
export const registerCoursesRoutes = <TState = RouteState>(
  router: Router,
  deps: CoursesRoutesDeps<TState>,
): Router => {
  const nowExtra = deps.now !== undefined ? { now: deps.now } : {};
  const listCourses = createListCoursesUseCase({ withUoW: deps.withUoW });
  const getCourseBySlug = createGetCourseBySlugUseCase({ withUoW: deps.withUoW });
  const createCourse = createCreateCourseUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const updateCourse = createUpdateCourseUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const publishCourseLessons = createPublishCourseLessonsUseCase({
    withUoW: deps.withUoW,
    ...nowExtra,
  });
  const deleteCourse = createDeleteCourseUseCase({ withUoW: deps.withUoW });

  const adminMiddlewares: readonly RouteMiddleware<unknown, unknown, unknown, TState>[] = [
    deps.requireAuth,
    deps.requireAdmin,
  ];
  const optionalAuthMiddlewares: readonly RouteMiddleware<unknown, unknown, unknown, TState>[] =
    deps.optionalAuth !== undefined ? [deps.optionalAuth] : [];

  const withListRoute = (current: Router): Router =>
    get<undefined, typeof listCoursesQuerySchema, undefined, TState>(current, '/courses', {
      querySchema: listCoursesQuerySchema,
      handler: async (ctx) => {
        const courses = await listCourses({
          ...(ctx.query.category_id !== undefined ? { categoryId: ctx.query.category_id } : {}),
          ...(ctx.query.search !== undefined ? { search: ctx.query.search } : {}),
        });
        const body: CoursesListDto = Object.freeze({ courses });
        return { status: 200, body };
      },
    });

  const withGetBySlugRoute = (current: Router): Router =>
    get<typeof courseSlugParamSchema, undefined, undefined, TState>(current, '/courses/:slug', {
      paramsSchema: courseSlugParamSchema,
      middlewares: optionalAuthMiddlewares,
      handler: async (ctx) => {
        const course = await getCourseBySlug({
          slug: ctx.params.slug,
          includeUnpublished: isAdminState(ctx.state),
        });
        return { status: 200, body: course };
      },
    });

  const withCreateRoute = (current: Router): Router =>
    post<undefined, undefined, typeof createCourseBodySchema, TState>(current, '/courses', {
      bodySchema: createCourseBodySchema,
      middlewares: adminMiddlewares,
      handler: async (ctx) => {
        const created = await createCourse({
          name: ctx.body.name,
          ...(ctx.body.slug !== undefined ? { slug: ctx.body.slug } : {}),
          description: ctx.body.description,
          ...(ctx.body.thumbnail_url !== undefined ? { thumbnailUrl: ctx.body.thumbnail_url } : {}),
          ...(ctx.body.category_ids !== undefined ? { categoryIds: ctx.body.category_ids } : {}),
        });
        return { status: 201, body: created };
      },
    });

  const withUpdateRoute = (current: Router): Router =>
    patch<typeof courseIdParamSchema, undefined, typeof updateCourseBodySchema, TState>(
      current,
      '/courses/:course_id',
      {
        paramsSchema: courseIdParamSchema,
        bodySchema: updateCourseBodySchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          const updated = await updateCourse({
            courseId: ctx.params.course_id,
            ...(ctx.body.name !== undefined ? { name: ctx.body.name } : {}),
            ...(ctx.body.slug !== undefined ? { slug: ctx.body.slug } : {}),
            ...(ctx.body.description !== undefined ? { description: ctx.body.description } : {}),
            ...(ctx.body.thumbnail_url !== undefined
              ? { thumbnailUrl: ctx.body.thumbnail_url }
              : {}),
            ...(ctx.body.category_ids !== undefined
              ? { categoryIds: ctx.body.category_ids }
              : {}),
          });
          return { status: 200, body: updated };
        },
      },
    );

  const withPublishLessonsRoute = (current: Router): Router =>
    patch<typeof courseIdParamSchema, undefined, typeof publishCourseLessonsBodySchema, TState>(
      current,
      '/courses/:course_id/lessons/publish',
      {
        paramsSchema: courseIdParamSchema,
        bodySchema: publishCourseLessonsBodySchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          const result = await publishCourseLessons({
            courseId: ctx.params.course_id,
            published: ctx.body.published,
          });
          return { status: 200, body: result };
        },
      },
    );

  const withDeleteRoute = (current: Router): Router =>
    del<typeof courseIdParamSchema, undefined, undefined, TState>(
      current,
      '/courses/:course_id',
      {
        paramsSchema: courseIdParamSchema,
        middlewares: adminMiddlewares,
        handler: async (ctx) => {
          await deleteCourse(ctx.params.course_id);
          return { status: 204 };
        },
      },
    );

  const registrations: readonly ((current: Router) => Router)[] = [
    withListRoute,
    withGetBySlugRoute,
    withCreateRoute,
    withUpdateRoute,
    withPublishLessonsRoute,
    withDeleteRoute,
  ];

  return registrations.reduce((currentRouter, register) => register(currentRouter), router);
};
