import type { PasswordHasherAdapter } from '../../../adapters/password-hasher.ts';
import type { TokenAdapter } from '../../../adapters/token.ts';
import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.ts';
import type { UnitOfWork } from '../../../infra/db/uow.ts';
import { conflictError } from '../../../shared/errors.ts';
import {
  toAuthUnitOfWork,
  type AuthRepositoryRegistry,
  type AuthResponseDto,
  type RegisterInput,
} from '../dtos.ts';
import { buildAuthResponse, persistRefreshSession, prepareRefreshSession } from './session.ts';

export interface RegisterUseCaseDeps<
  TRegistry extends AuthRepositoryRegistry = AuthRepositoryRegistry,
> {
  readonly withUoW: UnitOfWork<TRegistry>;
  readonly passwordHasher: PasswordHasherAdapter;
  readonly tokenAdapter: TokenAdapter;
  readonly refreshTokenTtlSeconds: number;
  readonly now?: () => Date;
}

export type RegisterUseCase = (input: RegisterInput) => Promise<AuthResponseDto>;

const DEFAULT_STUDENT_ROLE = 'student';

/**
 * Registers a new student account, hashes the password with Argon2id + pepper,
 * persists a hashed refresh token, and issues an access/refresh token pair.
 */
export const createRegisterUseCase = <TRegistry extends AuthRepositoryRegistry>(
  deps: RegisterUseCaseDeps<TRegistry>,
): RegisterUseCase => {
  const now = deps.now ?? ((): Date => new Date());
  const authUoW = toAuthUnitOfWork(deps.withUoW);

  return async (input: RegisterInput): Promise<AuthResponseDto> => {
    const normalizedEmail = input.email.trim().toLowerCase();
    const trimmedUsername = input.username.trim();
    const passwordHash = await deps.passwordHasher.hash(input.password);
    const session = prepareRefreshSession(deps.tokenAdapter, deps.refreshTokenTtlSeconds, now);

    const createdUser = await authUoW.withUsersAndTokens((repos) => {
      try {
        const user = repos.users.createUser({
          email: normalizedEmail,
          username: trimmedUsername,
          passwordHash,
          role: DEFAULT_STUDENT_ROLE,
          nowIso: session.nowIso,
        });
        persistRefreshSession(repos.refreshTokens, user.id, session);
        return user;
      } catch (error: unknown) {
        if (isSqliteUniqueConstraintError(error)) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw conflictError('Email or username is already registered');
        }
        throw error;
      }
    });

    return buildAuthResponse(deps.tokenAdapter, createdUser, session.generatedRefresh.rawToken);
  };
};
