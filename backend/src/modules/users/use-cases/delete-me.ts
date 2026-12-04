import { notFoundError } from '../../../shared/errors.js';
import { nowSaoPauloIso } from '../../../shared/time.js';
import type { DeleteMeResult } from '../dtos.js';
import type { UsersUnitOfWork } from '../repository.js';

export interface DeleteMeDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly now?: () => Date;
}

export type DeleteMeUseCase = (userId: number) => Promise<DeleteMeResult>;

/**
 * Soft-deletes the authenticated user account (`active = 0`), revokes all refresh tokens,
 * and returns an instruction for the HTTP layer to clear authentication cookies.
 */
export const createDeleteMeUseCase = (deps: DeleteMeDeps): DeleteMeUseCase => {
  const getNow = deps.now ?? ((): Date => new Date());

  return (userId: number): Promise<DeleteMeResult> =>
    deps.withUoW({ repos: { users: true }, mode: 'immediate' }, (repos) => {
      const existing = repos.users.findById(userId);
      if (existing === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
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
