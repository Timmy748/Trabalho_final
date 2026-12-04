import type { PasswordHasherAdapter } from '../../../adapters/password-hasher.js';
import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.js';
import { conflictError, notFoundError, unauthorizedError } from '../../../shared/errors.js';
import { nowSaoPauloIso } from '../../../shared/time.js';
import { toPublicUserDto, type PublicUserDto, type UpdateMeInput } from '../dtos.js';
import type { UsersUnitOfWork } from '../repository.js';

export interface UpdateMeDeps {
  readonly withUoW: UsersUnitOfWork;
  readonly passwordHasher: PasswordHasherAdapter;
  readonly now?: () => Date;
}

export type UpdateMeUseCase = (input: UpdateMeInput) => Promise<PublicUserDto>;

/**
 * Updates the authenticated user's profile fields and optionally hashes a new password.
 */
export const createUpdateMeUseCase = (deps: UpdateMeDeps): UpdateMeUseCase => {
  const getNow = deps.now ?? ((): Date => new Date());

  return async (input: UpdateMeInput): Promise<PublicUserDto> => {
    const existing = await deps.withUoW({ repos: { users: true }, mode: 'read' }, (repos) =>
      repos.users.findById(input.userId),
    );

    if (existing === null) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError('User not found');
    }
    if (!existing.active) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('User account is inactive');
    }

    if (input.current_password !== undefined) {
      const validCurrent = await deps.passwordHasher.verify(
        input.current_password,
        existing.passwordHash,
      );
      if (!validCurrent) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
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
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError('User not found');
        }

        return toPublicUserDto(updated);
      } catch (err: unknown) {
        if (isSqliteUniqueConstraintError(err)) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw conflictError('Username already in use');
        }
        throw err;
      }
    });
  };
};
