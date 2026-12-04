import { notFoundError } from '../../../shared/errors.js';
import {
  addSecondsSaoPauloIso,
  nowSaoPauloIso,
  toSaoPauloIso,
} from '../../../shared/time.js';
import type { AssignUserPlanInput, UserPlanDto } from '../dtos.js';
import type { UsersUnitOfWork } from '../repository.js';

const SECONDS_PER_DAY = 86_400;

export interface AssignUserPlanDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly now?: () => Date;
}

export type AssignUserPlanUseCase = (input: AssignUserPlanInput) => Promise<UserPlanDto>;

/**
 * Manually assigns or renews a plan for a user (Admin).
 * When extending an active plan with the same plan_id and no explicit expires_at,
 * duration is added starting from max(now, currentExpiresAt).
 */
export const createAssignUserPlanUseCase = (deps: AssignUserPlanDeps): AssignUserPlanUseCase => {
  const getNow = deps.now ?? ((): Date => new Date());

  return (input: AssignUserPlanInput): Promise<UserPlanDto> =>
    deps.withUoW({ repos: { users: true, userPlans: true }, mode: 'immediate' }, (repos) => {
      const user = repos.users.findById(input.userId);
      if (user === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError('User not found');
      }

      const plan = repos.userPlans.findPlanExistsAndValue(input.plan_id);
      if (plan === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError('Plan not found');
      }

      const currentNow = getNow();
      const nowIso = nowSaoPauloIso(currentNow);

      const expiresAtIso = ((): string => {
        if (input.expires_at !== undefined) {
          return toSaoPauloIso(new Date(Date.parse(input.expires_at)));
        }

        const existingActive = repos.userPlans.findActivePlanByUserIdAndPlanId(
          input.userId,
          input.plan_id,
          nowIso,
        );

        const existingExpiryMs =
          existingActive !== null ? Date.parse(existingActive.expires_at) : Number.NaN;
        const baseDate =
          Number.isFinite(existingExpiryMs) && existingExpiryMs > currentNow.getTime()
            ? new Date(existingExpiryMs)
            : currentNow;

        return addSecondsSaoPauloIso(baseDate, input.duration_days * SECONDS_PER_DAY);
      })();

      return repos.userPlans.createUserPlan({
        userId: input.userId,
        planId: input.plan_id,
        paymentValue: input.payment_value,
        createdAt: nowIso,
        expiresAt: expiresAtIso,
      });
    });
};
