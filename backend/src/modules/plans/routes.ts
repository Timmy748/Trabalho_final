import { del, get, patch, post, type Middleware, type Router } from '../../core/router/router.ts';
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
import { createUnlinkCourseFromPlanUseCase } from './use-cases/unlink-course-from-plan.ts';
import { createUpdatePlanUseCase } from './use-cases/update-plan.ts';

export interface PlansRouteDeps {
  readonly withUoW: PlansUoW;
  readonly requireAuth: Middleware;
  readonly requireAdmin: Middleware;
  readonly now?: () => string;
}

/**
 * Registers all `/plans` HTTP routes onto an immutable Router.
 */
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

  return del(withLinkCourses, '/plans/:plan_id/courses/:course_id', {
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
};
