import type { PlanDto } from '../dtos.ts';
import type { PlansUoW } from '../repository.ts';

export interface ListPlansDeps {
  readonly withUoW: PlansUoW;
}

export type ListPlansUseCase = () => Promise<readonly PlanDto[]>;

export const createListPlansUseCase =
  (deps: ListPlansDeps): ListPlansUseCase =>
  (): Promise<readonly PlanDto[]> =>
    deps.withUoW({ repos: { plans: true }, mode: 'read' }, (repos) => repos.plans.listPlans());
