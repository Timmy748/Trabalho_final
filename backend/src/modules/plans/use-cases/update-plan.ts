import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { PlanDto, UpdatePlanInput } from '../dtos.ts';
import type { PlansUoW } from '../repository.ts';

export interface UpdatePlanDeps {
  readonly withUoW: PlansUoW;
  readonly now?: () => string;
}

export type UpdatePlanUseCase = (planId: number, input: UpdatePlanInput) => Promise<PlanDto>;

export const createUpdatePlanUseCase =
  (deps: UpdatePlanDeps): UpdatePlanUseCase =>
  (planId: number, input: UpdatePlanInput): Promise<PlanDto> => {
    const now = deps.now ?? nowSaoPauloIso;
    const nowIso = now();

    return deps.withUoW({ plans: true }, (repos): PlanDto => {
      const updated = repos.plans.updatePlan(planId, input, nowIso);
      if (updated === null) {
        throw notFoundError(`Plan ${planId} not found`);
      }
      return updated;
    });
  };
