import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { DeleteMeResult } from '../dtos.ts';
import type { UsersUnitOfWork } from '../repository.ts';

export interface DeleteMeDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly now?: () => Date;
}

export type DeleteMeUseCase = (userId: number) => Promise<DeleteMeResult>;

export const createDeleteMeUseCase = (deps: DeleteMeDeps): DeleteMeUseCase => {
  const getNow = deps.now ?? ((): Date => new Date());

  return (userId: number): Promise<DeleteMeResult> =>
    deps.withUoW({ repos: { users: true }, mode: 'immediate' }, (repos) => {
      const existing = repos.users.findById(userId);
      if (existing === null) {
        throw notFoundError('User not found');
      }

      const updatedAt = nowSaoPauloIso(getNow());
      repos.users.softDeleteUser(userId, updatedAt);
      repos.users.revokeAllUserRefreshTokens(userId);

      return Object.freeze({
        deleted: true,
        clearCookies: true,
      });
    });
};
