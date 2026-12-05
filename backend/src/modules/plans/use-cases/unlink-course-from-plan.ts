import { notFoundError } from '../../../shared/errors.ts';
import type { UnlinkCourseFromPlanInput } from '../dtos.ts';
import type { PlansUoW } from '../repository.ts';

export interface UnlinkCourseFromPlanDeps {
  readonly withUoW: PlansUoW;
}

export type UnlinkCourseFromPlanUseCase = (input: UnlinkCourseFromPlanInput) => Promise<void>;

/**
 * Creates a use case that removes a course association from a plan.
 */
export const createUnlinkCourseFromPlanUseCase =
  (deps: UnlinkCourseFromPlanDeps): UnlinkCourseFromPlanUseCase =>
  (input: UnlinkCourseFromPlanInput): Promise<void> =>
    deps.withUoW({ plans: true }, (repos): void => {
      const result = repos.plans.unlinkCourse(input.planId, input.courseId);
      if (!result.ok) {
        if (result.reason === 'plan_not_found') {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError(`Plan ${input.planId} not found`);
        }
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(
          `Course ${input.courseId} is not linked to plan ${input.planId}`,
        );
      }
    });
