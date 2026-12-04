import {
  serializeClearAuthCookies,
  type ClearAuthCookieConfig,
} from '../../adapters/cookies.js';
import type { PasswordHasherAdapter } from '../../adapters/password-hasher.js';
import {
  del,
  get,
  patch,
  post,
  type Middleware,
  type RouteMiddleware,
  type Router,
} from '../../core/router/router.js';
import type { UserAuthContext } from './dtos.js';
import type { UsersUnitOfWork } from './repository.js';
import {
  adminUpdateUserBodySchema,
  assignUserPlanBodySchema,
  listUsersQuerySchema,
  updateMeBodySchema,
  userIdParamSchema,
} from './schemas.js';
import { createAdminUpdateUserUseCase } from './use-cases/admin-update-user.js';
import { createAssignUserPlanUseCase } from './use-cases/assign-user-plan.js';
import { createDeleteMeUseCase } from './use-cases/delete-me.js';
import { createGetMeUseCase } from './use-cases/get-me.js';
import { createGetUserByIdUseCase } from './use-cases/get-user-by-id.js';
import { createListUsersUseCase } from './use-cases/list-users.js';
import { createUpdateMeUseCase } from './use-cases/update-me.js';

export interface AuthenticatedRouteState {
  readonly auth: UserAuthContext;
}

export interface UsersRoutesDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly passwordHasher: PasswordHasherAdapter;
  readonly cookieConfig: ClearAuthCookieConfig;
  readonly requireAuth: Middleware;
  readonly requireAdmin: RouteMiddleware<unknown, unknown, unknown, AuthenticatedRouteState>;
  readonly now?: () => Date;
}

/**
 * Registers all `/users` routes (self-service profile and admin management) onto a Router,
 * returning a new immutable Router.
 */
export const registerUsersRoutes = (router: Router, deps: UsersRoutesDeps): Router => {
  const getMe = createGetMeUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const updateMe = createUpdateMeUseCase({
    withUoW: deps.withUoW,
    passwordHasher: deps.passwordHasher,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const deleteMe = createDeleteMeUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const listUsers = createListUsersUseCase({
    withUoW: deps.withUoW,
  });
  const getUserById = createGetUserByIdUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const adminUpdateUser = createAdminUpdateUserUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const assignUserPlan = createAssignUserPlanUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });

  const authMiddleware: RouteMiddleware<unknown, unknown, unknown, AuthenticatedRouteState> =
    deps.requireAuth;
  const adminMiddlewares: readonly RouteMiddleware<
    unknown,
    unknown,
    unknown,
    AuthenticatedRouteState
  >[] = [deps.requireAuth, deps.requireAdmin];

  const r1 = get<undefined, undefined, undefined, AuthenticatedRouteState>(router, '/users/me', {
    middlewares: [authMiddleware],
    handler: async (ctx) => {
      const profile = await getMe(ctx.state.auth.userId);
      return {
        status: 200,
        body: profile,
      };
    },
  });

  const r2 = patch<undefined, undefined, typeof updateMeBodySchema, AuthenticatedRouteState>(
    r1,
    '/users/me',
    {
      bodySchema: updateMeBodySchema,
      middlewares: [authMiddleware],
      handler: async (ctx) => {
        const updated = await updateMe({
          userId: ctx.state.auth.userId,
          ...ctx.body,
        });
        return {
          status: 200,
          body: updated,
        };
      },
    },
  );

  const r3 = del<undefined, undefined, undefined, AuthenticatedRouteState>(r2, '/users/me', {
    middlewares: [authMiddleware],
    handler: async (ctx) => {
      const result = await deleteMe(ctx.state.auth.userId);
      return {
        status: 200,
        body: { deleted: result.deleted },
        cookies: serializeClearAuthCookies(deps.cookieConfig),
      };
    },
  });

  const r4 = get<undefined, typeof listUsersQuerySchema, undefined, AuthenticatedRouteState>(
    r3,
    '/users',
    {
      querySchema: listUsersQuerySchema,
      middlewares: adminMiddlewares,
      handler: async (ctx) => {
        const result = await listUsers({ ...ctx.query });
        return {
          status: 200,
          body: result,
        };
      },
    },
  );

  const r5 = get<typeof userIdParamSchema, undefined, undefined, AuthenticatedRouteState>(
    r4,
    '/users/:user_id',
    {
      paramsSchema: userIdParamSchema,
      middlewares: adminMiddlewares,
      handler: async (ctx) => {
        const user = await getUserById(ctx.params.user_id);
        return {
          status: 200,
          body: user,
        };
      },
    },
  );

  const r6 = patch<
    typeof userIdParamSchema,
    undefined,
    typeof adminUpdateUserBodySchema,
    AuthenticatedRouteState
  >(r5, '/users/:user_id', {
    paramsSchema: userIdParamSchema,
    bodySchema: adminUpdateUserBodySchema,
    middlewares: adminMiddlewares,
    handler: async (ctx) => {
      const updated = await adminUpdateUser({
        userId: ctx.params.user_id,
        ...ctx.body,
      });
      return {
        status: 200,
        body: updated,
      };
    },
  });

  const r7 = post<
    typeof userIdParamSchema,
    undefined,
    typeof assignUserPlanBodySchema,
    AuthenticatedRouteState
  >(r6, '/users/:user_id/plan', {
    paramsSchema: userIdParamSchema,
    bodySchema: assignUserPlanBodySchema,
    middlewares: adminMiddlewares,
    handler: async (ctx) => {
      const createdPlan = await assignUserPlan({
        userId: ctx.params.user_id,
        ...ctx.body,
      });
      return {
        status: 201,
        body: createdPlan,
      };
    },
  });

  return r7;
};
