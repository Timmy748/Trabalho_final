import { notFoundError } from '../../../shared/errors.js';
import { nowSaoPauloIso } from '../../../shared/time.js';
import type { PlanDto, UpdatePlanInput } from '../dtos.js';
import type { PlansUoW } from '../repository.js';

export interface UpdatePlanDeps {
  readonly withUoW: PlansUoW;
  readonly now?: () => string;
}

export type UpdatePlanUseCase = (planId: number, input: UpdatePlanInput) => Promise<PlanDto>;

/**
 * Creates a use case that updates an existing plan's metadata.
 */
export const createUpdatePlanUseCase =
  (deps: UpdatePlanDeps): UpdatePlanUseCase =>
  (planId: number, input: UpdatePlanInput): Promise<PlanDto> => {
    const now = deps.now ?? nowSaoPauloIso;
    const nowIso = now();

    return deps.withUoW({ plans: true }, (repos): PlanDto => {
      const updated = repos.plans.updatePlan(planId, input, nowIso);
      if (updated === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Plan ${planId} not found`);
      }
      return updated;
    });
  };
