import {
  del,
  get,
  patch,
  post,
  type RouteMiddleware,
  type Router,
  type RouteState,
} from '../../core/router/router.js';
import type { ModulesListDto } from './dtos.js';
import {
  courseIdParamSchema,
  courseModulesSlugParamSchema,
  createModuleBodySchema,
  moduleIdParamSchema,
  reorderModulesBodySchema,
  updateModuleBodySchema,
} from './schemas.js';
import { createCreateModuleUseCase } from './use-cases/create-module.js';
import { createDeleteModuleUseCase } from './use-cases/delete-module.js';
import { createListModulesUseCase } from './use-cases/list-modules.js';
import { createReorderModulesUseCase } from './use-cases/reorder-modules.js';
import type { ModulesUnitOfWork } from './use-cases/types.js';
import { createUpdateModuleUseCase } from './use-cases/update-module.js';

export interface ModulesRoutesDeps<TState = RouteState> {
  readonly withUoW: ModulesUnitOfWork;
  readonly requireAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly requireAdmin: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly optionalAuth?: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly now?: () => string;
}

/**
 * Registers all course module endpoints on the given immutable Router
 * without coupling to the `auth` module.
 */
export const registerModulesRoutes = <TState = RouteState>(
  router: Router,
  deps: ModulesRoutesDeps<TState>,
): Router => {
  const nowExtra = deps.now !== undefined ? { now: deps.now } : {};
  const listModules = createListModulesUseCase({ withUoW: deps.withUoW });
  const createModule = createCreateModuleUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const updateModule = createUpdateModuleUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const reorderModules = createReorderModulesUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const deleteModule = createDeleteModuleUseCase({ withUoW: deps.withUoW });

  // Share the `:slug` param name with GET /courses/:slug on the GET Radix tree.
  const withListRoute = (current: Router): Router =>
    get<typeof courseModulesSlugParamSchema, undefined, undefined, TState>(
      current,
      '/courses/:slug/modules',
      {
        paramsSchema: courseModulesSlugParamSchema,
        middlewares: [deps.requireAuth],
        handler: async (ctx) => {
          const modules = await listModules(ctx.params.slug);
          const body: ModulesListDto = Object.freeze({ modules });
          return { status: 200, body };
        },
      },
    );

  const withCreateRoute = (current: Router): Router =>
    post<typeof courseIdParamSchema, undefined, typeof createModuleBodySchema, TState>(
      current,
      '/courses/:course_id/modules',
      {
        paramsSchema: courseIdParamSchema,
        bodySchema: createModuleBodySchema,
        middlewares: [deps.requireAuth, deps.requireAdmin],
        handler: async (ctx) => {
          const created = await createModule({
            courseId: ctx.params.course_id,
            title: ctx.body.title,
            ...(ctx.body.order !== undefined ? { order: ctx.body.order } : {}),
          });
          return { status: 201, body: created };
        },
      },
    );

  const withUpdateRoute = (current: Router): Router =>
    patch<typeof moduleIdParamSchema, undefined, typeof updateModuleBodySchema, TState>(
      current,
      '/modules/:module_id',
      {
        paramsSchema: moduleIdParamSchema,
        bodySchema: updateModuleBodySchema,
        middlewares: [deps.requireAuth, deps.requireAdmin],
        handler: async (ctx) => {
          const updated = await updateModule({
            id: ctx.params.module_id,
            title: ctx.body.title,
          });
          return { status: 200, body: updated };
        },
      },
    );

  const withReorderRoute = (current: Router): Router =>
    patch<typeof courseIdParamSchema, undefined, typeof reorderModulesBodySchema, TState>(
      current,
      '/courses/:course_id/modules/reorder',
      {
        paramsSchema: courseIdParamSchema,
        bodySchema: reorderModulesBodySchema,
        middlewares: [deps.requireAuth, deps.requireAdmin],
        handler: async (ctx) => {
          const modules = await reorderModules({
            courseId: ctx.params.course_id,
            moduleIds: ctx.body.module_ids,
          });
          const body: ModulesListDto = Object.freeze({ modules });
          return { status: 200, body };
        },
      },
    );

  const withDeleteRoute = (current: Router): Router =>
    del<typeof moduleIdParamSchema, undefined, undefined, TState>(
      current,
      '/modules/:module_id',
      {
        paramsSchema: moduleIdParamSchema,
        middlewares: [deps.requireAuth, deps.requireAdmin],
        handler: async (ctx) => {
          await deleteModule(ctx.params.module_id);
          return { status: 204 };
        },
      },
    );

  const registrations: readonly ((current: Router) => Router)[] = [
    withListRoute,
    withCreateRoute,
    withUpdateRoute,
    withReorderRoute,
    withDeleteRoute,
  ];

  return registrations.reduce((currentRouter, register) => register(currentRouter), router);
};
