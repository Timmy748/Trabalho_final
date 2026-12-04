import { conflictError, notFoundError } from '../../../shared/errors.js';
import type { PlansUoW } from '../repository.js';

export interface DeletePlanDeps {
  readonly withUoW: PlansUoW;
}

export type DeletePlanUseCase = (planId: number) => Promise<void>;

/**
 * Creates a use case that deletes a plan unless it is referenced by user plans.
 */
export const createDeletePlanUseCase =
  (deps: DeletePlanDeps): DeletePlanUseCase =>
  (planId: number): Promise<void> =>
    deps.withUoW({ plans: true }, (repos): void => {
      const outcome = repos.plans.deletePlan(planId);
      if (outcome === 'not_found') {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Plan ${planId} not found`);
      }
      if (outcome === 'in_use') {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw conflictError(`Plan ${planId} cannot be deleted because it is referenced by user plans`);
      }
    });
