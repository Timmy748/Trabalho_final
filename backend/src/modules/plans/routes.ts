import { del, get, patch, post, type Middleware, type Router } from '../../core/router/router.ts';
import { unauthorizedError } from '../../shared/errors.ts';
import type { PlansUoW } from './repository.ts';
import {
  createPlanBodySchema,
  linkPlanCoursesBodySchema,
  planCourseParamsSchema,
  planIdParamSchema,
  updatePlanBodySchema,
} from './schemas.ts';
import { createCreatePlanUseCase } from './use-cases/create-plan.ts';
import { createDeletePlanUseCase } from './use-cases/delete-plan.ts';
import { createGetPlanDetailsUseCase } from './use-cases/get-plan-details.ts';
import { createLinkCoursesToPlanUseCase } from './use-cases/link-courses-to-plan.ts';
import { createListPlansUseCase } from './use-cases/list-plans.ts';
import {
  createSubscribePlanUseCase,
  type SubscribePlanUoW,
} from './use-cases/subscribe-plan.ts';
import { createUnlinkCourseFromPlanUseCase } from './use-cases/unlink-course-from-plan.ts';
import { createUpdatePlanUseCase } from './use-cases/update-plan.ts';

export interface PlansRouteDeps {
  readonly withUoW: PlansUoW & SubscribePlanUoW;
  readonly requireAuth: Middleware;
  readonly requireAdmin: Middleware;
  readonly now?: () => string;
}

const extractAuthUserId = (state: unknown): number => {
  if (typeof state !== 'object' || state === null || !('auth' in state)) {
    throw unauthorizedError('Authentication required');
  }
  const auth = (state as { readonly auth?: unknown }).auth;
  if (typeof auth !== 'object' || auth === null || !('userId' in auth)) {
    throw unauthorizedError('Authentication required');
  }
  const userId = (auth as { readonly userId?: unknown }).userId;
  if (typeof userId !== 'number' || !Number.isInteger(userId) || userId <= 0) {
    throw unauthorizedError('Authentication required');
  }
  return userId;
};

export const registerPlansRoutes = (router: Router, deps: PlansRouteDeps): Router => {
  const listPlans = createListPlansUseCase({ withUoW: deps.withUoW });
  const getPlanDetails = createGetPlanDetailsUseCase({ withUoW: deps.withUoW });
  const createPlan = createCreatePlanUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const updatePlan = createUpdatePlanUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const deletePlan = createDeletePlanUseCase({ withUoW: deps.withUoW });
  const linkCoursesToPlan = createLinkCoursesToPlanUseCase({ withUoW: deps.withUoW });
  const unlinkCourseFromPlan = createUnlinkCourseFromPlanUseCase({ withUoW: deps.withUoW });
  const subscribePlan = createSubscribePlanUseCase({
    withUoW: deps.withUoW,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });

  const adminMiddlewares: readonly Middleware[] = Object.freeze([
    deps.requireAuth,
    deps.requireAdmin,
  ]);

  const withListPlans = get(router, '/plans', {
    handler: async () => ({
      status: 200,
      body: await listPlans(),
    }),
  });

  const withGetPlanDetails = get(withListPlans, '/plans/:plan_id', {
    paramsSchema: planIdParamSchema,
    handler: async (ctx) => ({
      status: 200,
      body: await getPlanDetails(ctx.params.plan_id),
    }),
  });

  const withCreatePlan = post(withGetPlanDetails, '/plans', {
    bodySchema: createPlanBodySchema,
    middlewares: adminMiddlewares,
    handler: async (ctx) => ({
      status: 201,
      body: await createPlan({
        name: ctx.body.name,
        value: ctx.body.value,
      }),
    }),
  });

  const withUpdatePlan = patch(withCreatePlan, '/plans/:plan_id', {
    paramsSchema: planIdParamSchema,
    bodySchema: updatePlanBodySchema,
    middlewares: adminMiddlewares,
    handler: async (ctx) => ({
      status: 200,
      body: await updatePlan(ctx.params.plan_id, ctx.body),
    }),
  });

  const withDeletePlan = del(withUpdatePlan, '/plans/:plan_id', {
    paramsSchema: planIdParamSchema,
    middlewares: adminMiddlewares,
    handler: async (ctx) => {
      await deletePlan(ctx.params.plan_id);
      return { status: 204 };
    },
  });

  const withLinkCourses = post(withDeletePlan, '/plans/:plan_id/courses', {
    paramsSchema: planIdParamSchema,
    bodySchema: linkPlanCoursesBodySchema,
    middlewares: adminMiddlewares,
    handler: async (ctx) => ({
      status: 200,
      body: await linkCoursesToPlan({
        planId: ctx.params.plan_id,
        courseIds: ctx.body.course_ids,
      }),
    }),
  });

  const withUnlinkCourse = del(withLinkCourses, '/plans/:plan_id/courses/:course_id', {
    paramsSchema: planCourseParamsSchema,
    middlewares: adminMiddlewares,
    handler: async (ctx) => {
      await unlinkCourseFromPlan({
        planId: ctx.params.plan_id,
        courseId: ctx.params.course_id,
      });
      return { status: 204 };
    },
  });

  return post(withUnlinkCourse, '/plans/:plan_id/subscribe', {
    paramsSchema: planIdParamSchema,
    middlewares: [deps.requireAuth],
    handler: async (ctx) => {
      const userId = extractAuthUserId(ctx.state);
      const subscribed = await subscribePlan({
        userId,
        planId: ctx.params.plan_id,
      });
      return { status: 200, body: subscribed };
    },
  });
};
