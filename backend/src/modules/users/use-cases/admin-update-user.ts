import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import { toPublicUserDto, type AdminUpdateUserInput, type PublicUserDto } from '../dtos.ts';
import type { UsersUnitOfWork } from '../repository.ts';

export interface AdminUpdateUserDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly now?: () => Date;
}

export type AdminUpdateUserUseCase = (input: AdminUpdateUserInput) => Promise<PublicUserDto>;

/**
 * Updates a user's role or active status by ID (Admin).
 */
export const createAdminUpdateUserUseCase = (
  deps: AdminUpdateUserDeps,
): AdminUpdateUserUseCase => {
  const getNow = deps.now ?? ((): Date => new Date());

  return (input: AdminUpdateUserInput): Promise<PublicUserDto> =>
    deps.withUoW({ repos: { users: true }, mode: 'immediate' }, (repos) => {
      const existing = repos.users.findById(input.userId);
      if (existing === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError('User not found');
      }

      const updatedAt = nowSaoPauloIso(getNow());
      const updated = repos.users.adminUpdateUser(input.userId, {
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        updatedAt,
      });

      if (updated === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError('User not found');
      }

      if (input.active === false) {
        repos.users.revokeAllUserRefreshTokens(input.userId);
      }

      return toPublicUserDto(updated);
    });
};
