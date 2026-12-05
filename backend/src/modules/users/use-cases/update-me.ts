import type { PasswordHasherAdapter } from '../../../adapters/password-hasher.ts';
import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.ts';
import { conflictError, notFoundError, unauthorizedError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import { toPublicUserDto, type PublicUserDto, type UpdateMeInput } from '../dtos.ts';
import type { UsersUnitOfWork } from '../repository.ts';

export interface UpdateMeDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly passwordHasher: PasswordHasherAdapter;
  readonly now?: () => Date;
}

export type UpdateMeUseCase = (input: UpdateMeInput) => Promise<PublicUserDto>;

export const createUpdateMeUseCase = (deps: UpdateMeDeps): UpdateMeUseCase => {
  const getNow = deps.now ?? ((): Date => new Date());

  return async (input: UpdateMeInput): Promise<PublicUserDto> => {
    const existing = await deps.withUoW({ repos: { users: true }, mode: 'read' }, (repos) =>
      repos.users.findById(input.userId),
    );

    if (existing === null) {
      throw notFoundError('User not found');
    }
    if (!existing.active) {
      throw unauthorizedError('User account is inactive');
    }

    if (input.current_password !== undefined) {
      const validCurrent = await deps.passwordHasher.verify(
        input.current_password,
        existing.passwordHash,
      );
      if (!validCurrent) {
        throw unauthorizedError('Current password is incorrect');
      }
    }

    const passwordHash =
      input.password !== undefined ? await deps.passwordHasher.hash(input.password) : undefined;

    const hasProfileUpdates =
      input.username !== undefined ||
      input.preferences !== undefined ||
      input.profile_picture !== undefined ||
      passwordHash !== undefined;

    if (!hasProfileUpdates) {
      return toPublicUserDto(existing);
    }

    const updatedAt = nowSaoPauloIso(getNow());

    return deps.withUoW({ repos: { users: true }, mode: 'immediate' }, (repos) => {
      try {
        const updated = repos.users.updateProfile(input.userId, {
          ...(input.username !== undefined ? { username: input.username } : {}),
          ...(input.preferences !== undefined ? { preferences: input.preferences } : {}),
          ...(input.profile_picture !== undefined ? { profilePicture: input.profile_picture } : {}),
          ...(passwordHash !== undefined ? { passwordHash } : {}),
          updatedAt,
        });

        if (updated === null) {
          throw notFoundError('User not found');
        }

        return toPublicUserDto(updated);
      } catch (err: unknown) {
        if (isSqliteUniqueConstraintError(err)) {
          throw conflictError('Username already in use');
        }
        throw err;
      }
    });
  };
};
