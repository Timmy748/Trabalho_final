import { nowSaoPauloIso } from '../../../shared/time.js';
import type { CreatePlanInput, PlanDto } from '../dtos.js';
import type { PlansUoW } from '../repository.js';

export interface CreatePlanDeps {
  readonly withUoW: PlansUoW;
  readonly now?: () => string;
}

export type CreatePlanUseCase = (input: CreatePlanInput) => Promise<PlanDto>;

/**
 * Creates a use case that creates a new subscription plan.
 */
export const createCreatePlanUseCase =
  (deps: CreatePlanDeps): CreatePlanUseCase =>
  (input: CreatePlanInput): Promise<PlanDto> => {
    const now = deps.now ?? nowSaoPauloIso;
    const nowIso = now();

    return deps.withUoW({ plans: true }, (repos): PlanDto =>
      repos.plans.createPlan({
        name: input.name,
        value: input.value,
        nowIso,
      }),
    );
  };
