import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import { toPublicUserDto, type UserWithActivePlanDto } from '../dtos.ts';
import type { UsersUnitOfWork } from '../repository.ts';

export interface GetUserByIdDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly now?: () => Date;
}

export type GetUserByIdUseCase = (userId: number) => Promise<UserWithActivePlanDto>;

export const createGetUserByIdUseCase = (deps: GetUserByIdDeps): GetUserByIdUseCase => {
  const getNow = deps.now ?? ((): Date => new Date());

  return (userId: number): Promise<UserWithActivePlanDto> =>
    deps.withUoW({ repos: { users: true, userPlans: true }, mode: 'read' }, (repos) => {
      const user = repos.users.findById(userId);
      if (user === null) {
        throw notFoundError('User not found');
      }

      const activePlan = repos.userPlans.findActivePlanByUserId(userId, nowSaoPauloIso(getNow()));

      return Object.freeze({
        ...toPublicUserDto(user),
        active_plan: activePlan,
      });
    });
};
