import { notFoundError } from '../../../shared/errors.ts';
import type { PlanDetailsDto } from '../dtos.ts';
import type { PlansUoW } from '../repository.ts';

export interface GetPlanDetailsDeps {
  readonly withUoW: PlansUoW;
}

export type GetPlanDetailsUseCase = (planId: number) => Promise<PlanDetailsDto>;

/**
 * Creates a use case that retrieves a plan and its linked courses.
 */
export const createGetPlanDetailsUseCase =
  (deps: GetPlanDetailsDeps): GetPlanDetailsUseCase =>
  (planId: number): Promise<PlanDetailsDto> =>
    deps.withUoW({ repos: { plans: true }, mode: 'read' }, (repos): PlanDetailsDto => {
      const plan = repos.plans.findById(planId);
      if (plan === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Plan ${planId} not found`);
      }

      const courses = repos.plans.findPlanCourses(planId);
      return Object.freeze({
        ...plan,
        courses,
      });
    });
