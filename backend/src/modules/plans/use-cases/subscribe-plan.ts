import type { UoWTransactionMode } from '../../../infra/db/uow.ts';
import { notFoundError } from '../../../shared/errors.ts';
import { addSecondsSaoPauloIso, nowSaoPauloIso } from '../../../shared/time.ts';
import type { UserPlanDto } from '../../users/dtos.ts';
import type { UserPlansRepository, UsersRepository } from '../../users/repository.ts';

const SECONDS_PER_DAY = 86_400;
const STANDARD_DURATION_DAYS = 30;
const VITALICIO_DURATION_DAYS = 36_500;

export interface SubscribePlanUoWRepos {
  readonly users: UsersRepository;
  readonly userPlans: UserPlansRepository;
}

export type SubscribePlanUoW = <TResult>(
  selectionOrOptions:
    | { readonly users: true; readonly userPlans: true }
    | {
        readonly repos: { readonly users: true; readonly userPlans: true };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: SubscribePlanUoWRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;

export interface SubscribePlanDeps {
  readonly withUoW: SubscribePlanUoW;
  readonly now?: () => string;
}

export interface SubscribePlanInput {
  readonly userId: number;
  readonly planId: number;
}

export type SubscribePlanUseCase = (input: SubscribePlanInput) => Promise<UserPlanDto>;

const resolveDurationDays = (planName: string): number =>
  planName.toLowerCase().includes('vital') ? VITALICIO_DURATION_DAYS : STANDARD_DURATION_DAYS;

export const createSubscribePlanUseCase = (deps: SubscribePlanDeps): SubscribePlanUseCase => {
  const getNow = deps.now ?? ((): string => nowSaoPauloIso());

  return (input: SubscribePlanInput): Promise<UserPlanDto> =>
    deps.withUoW({ repos: { users: true, userPlans: true }, mode: 'immediate' }, (repos) => {
      const user = repos.users.findById(input.userId);
      if (user === null) {
        throw notFoundError('User not found');
      }

      const plan = repos.userPlans.findPlanExistsAndValue(input.planId);
      if (plan === null) {
        throw notFoundError('Plan not found');
      }

      const nowIso = getNow();
      const parsedNowMs = Date.parse(nowIso);
      const nowDate = Number.isFinite(parsedNowMs) ? new Date(parsedNowMs) : new Date();
      const durationDays = resolveDurationDays(plan.name);
      const expiresAtIso = addSecondsSaoPauloIso(nowDate, durationDays * SECONDS_PER_DAY);

      repos.userPlans.expireActivePlansForUser(input.userId, nowIso);

      return repos.userPlans.createUserPlan({
        userId: input.userId,
        planId: plan.id,
        paymentValue: plan.value,
        createdAt: nowIso,
        expiresAt: expiresAtIso,
      });
    });
};
