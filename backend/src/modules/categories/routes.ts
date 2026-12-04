import {
  del,
  get,
  patch,
  post,
  type RouteMiddleware,
  type Router,
  type RouteState,
} from '../../core/router/router.js';
import type { CategoriesListDto } from './dtos.js';
import {
  categoryIdParamSchema,
  createCategoryBodySchema,
  updateCategoryBodySchema,
} from './schemas.js';
import { createCreateCategoryUseCase } from './use-cases/create-category.js';
import { createDeleteCategoryUseCase } from './use-cases/delete-category.js';
import { createListCategoriesUseCase } from './use-cases/list-categories.js';
import type { CategoriesUnitOfWork } from './use-cases/types.js';
import { createUpdateCategoryUseCase } from './use-cases/update-category.js';

export interface CategoriesRoutesDeps<TState = RouteState> {
  readonly withUoW: CategoriesUnitOfWork;
  readonly requireAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly requireAdmin: RouteMiddleware<unknown, unknown, unknown, TState>;
  readonly now?: () => string;
}

/**
 * Registers all `/categories` HTTP endpoints on the given immutable Router
 * without coupling to the `auth` module.
 */
export const registerCategoriesRoutes = <TState = RouteState>(
  router: Router,
  deps: CategoriesRoutesDeps<TState>,
): Router => {
  const nowExtra = deps.now !== undefined ? { now: deps.now } : {};
  const listCategories = createListCategoriesUseCase({ withUoW: deps.withUoW });
  const createCategory = createCreateCategoryUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const updateCategory = createUpdateCategoryUseCase({ withUoW: deps.withUoW, ...nowExtra });
  const deleteCategory = createDeleteCategoryUseCase({ withUoW: deps.withUoW });

  const withListRoute = (current: Router): Router =>
    get(current, '/categories', {
      handler: async () => {
        const categories = await listCategories();
        const body: CategoriesListDto = Object.freeze({ categories });
        return { status: 200, body };
      },
    });

  const withCreateRoute = (current: Router): Router =>
    post<undefined, undefined, typeof createCategoryBodySchema, TState>(current, '/categories', {
      bodySchema: createCategoryBodySchema,
      middlewares: [deps.requireAuth, deps.requireAdmin],
      handler: async (ctx) => {
        const created = await createCategory({ name: ctx.body.name });
        return { status: 201, body: created };
      },
    });

  const withUpdateRoute = (current: Router): Router =>
    patch<typeof categoryIdParamSchema, undefined, typeof updateCategoryBodySchema, TState>(
      current,
      '/categories/:category_id',
      {
        paramsSchema: categoryIdParamSchema,
        bodySchema: updateCategoryBodySchema,
        middlewares: [deps.requireAuth, deps.requireAdmin],
        handler: async (ctx) => {
          const updated = await updateCategory({
            id: ctx.params.category_id,
            name: ctx.body.name,
          });
          return { status: 200, body: updated };
        },
      },
    );

  const withDeleteRoute = (current: Router): Router =>
    del<typeof categoryIdParamSchema, undefined, undefined, TState>(
      current,
      '/categories/:category_id',
      {
        paramsSchema: categoryIdParamSchema,
        middlewares: [deps.requireAuth, deps.requireAdmin],
        handler: async (ctx) => {
          await deleteCategory(ctx.params.category_id);
          return { status: 204 };
        },
      },
    );

  const registrations: readonly ((current: Router) => Router)[] = [
    withListRoute,
    withCreateRoute,
    withUpdateRoute,
    withDeleteRoute,
  ];

  return registrations.reduce((currentRouter, register) => register(currentRouter), router);
};
