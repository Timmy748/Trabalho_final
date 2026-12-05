import { notFoundError } from '../../../shared/errors.ts';
import type { PlanDetailsDto } from '../dtos.ts';
import type { PlansUoW } from '../repository.ts';

export interface GetPlanDetailsDeps {
  readonly withUoW: PlansUoW;
}

export type GetPlanDetailsUseCase = (planId: number) => Promise<PlanDetailsDto>;

export const createGetPlanDetailsUseCase =
  (deps: GetPlanDetailsDeps): GetPlanDetailsUseCase =>
  (planId: number): Promise<PlanDetailsDto> =>
    deps.withUoW({ repos: { plans: true }, mode: 'read' }, (repos): PlanDetailsDto => {
      const plan = repos.plans.findById(planId);
      if (plan === null) {
        throw notFoundError(`Plan ${planId} not found`);
      }

      const courses = repos.plans.findPlanCourses(planId);
      return Object.freeze({
        ...plan,
        courses,
      });
    });
