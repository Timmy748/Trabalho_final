import { notFoundError } from '../../../shared/errors.ts';
import type { LinkCoursesToPlanInput, PlanDetailsDto } from '../dtos.ts';
import type { PlansUoW } from '../repository.ts';

export interface LinkCoursesToPlanDeps {
  readonly withUoW: PlansUoW;
}

export type LinkCoursesToPlanUseCase = (input: LinkCoursesToPlanInput) => Promise<PlanDetailsDto>;

export const createLinkCoursesToPlanUseCase =
  (deps: LinkCoursesToPlanDeps): LinkCoursesToPlanUseCase =>
  (input: LinkCoursesToPlanInput): Promise<PlanDetailsDto> =>
    deps.withUoW({ plans: true }, (repos): PlanDetailsDto => {
      const linkResult = repos.plans.linkCourses(input.planId, input.courseIds);
      if (!linkResult.ok) {
        if (linkResult.reason === 'plan_not_found') {
          throw notFoundError(`Plan ${input.planId} not found`);
        }
        throw notFoundError(`Course(s) not found: ${linkResult.missingCourseIds.join(', ')}`);
      }

      const plan = repos.plans.findById(input.planId);
      if (plan === null) {
        throw notFoundError(`Plan ${input.planId} not found`);
      }

      const courses = repos.plans.findPlanCourses(input.planId);
      return Object.freeze({
        ...plan,
        courses,
      });
    });
