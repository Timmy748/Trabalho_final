import { notFoundError } from '../../../shared/errors.ts';
import type { UnlinkCourseFromPlanInput } from '../dtos.ts';
import type { PlansUoW } from '../repository.ts';

export interface UnlinkCourseFromPlanDeps {
  readonly withUoW: PlansUoW;
}

export type UnlinkCourseFromPlanUseCase = (input: UnlinkCourseFromPlanInput) => Promise<void>;

export const createUnlinkCourseFromPlanUseCase =
  (deps: UnlinkCourseFromPlanDeps): UnlinkCourseFromPlanUseCase =>
  (input: UnlinkCourseFromPlanInput): Promise<void> =>
    deps.withUoW({ plans: true }, (repos): void => {
      const result = repos.plans.unlinkCourse(input.planId, input.courseId);
      if (!result.ok) {
        if (result.reason === 'plan_not_found') {
          throw notFoundError(`Plan ${input.planId} not found`);
        }
        throw notFoundError(
          `Course ${input.courseId} is not linked to plan ${input.planId}`,
        );
      }
    });
