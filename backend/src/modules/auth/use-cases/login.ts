import type { PasswordHasherAdapter } from '../../../adapters/password-hasher.js';
import type { TokenAdapter } from '../../../adapters/token.js';
import type { UnitOfWork } from '../../../infra/db/uow.js';
import { forbiddenError, unauthorizedError } from '../../../shared/errors.js';
import {
  toAuthUnitOfWork,
  type AuthRepositoryRegistry,
  type AuthResponseDto,
  type LoginInput,
} from '../dtos.js';
import { buildAuthResponse, persistRefreshSession, prepareRefreshSession } from './session.js';

export interface LoginUseCaseDeps<
  TRegistry extends AuthRepositoryRegistry = AuthRepositoryRegistry,
> {
  readonly withUoW: UnitOfWork<TRegistry>;
  readonly passwordHasher: PasswordHasherAdapter;
  readonly tokenAdapter: TokenAdapter;
  readonly refreshTokenTtlSeconds: number;
  readonly now?: () => Date;
}

export type LoginUseCase = (input: LoginInput) => Promise<AuthResponseDto>;

/**
 * Authenticates a user by email and password, verifies active status,
 * persists a new refresh token, and issues an access/refresh token pair.
 */
export const createLoginUseCase = <TRegistry extends AuthRepositoryRegistry>(
  deps: LoginUseCaseDeps<TRegistry>,
): LoginUseCase => {
  const now = deps.now ?? ((): Date => new Date());
  const authUoW = toAuthUnitOfWork(deps.withUoW);

  return async (input: LoginInput): Promise<AuthResponseDto> => {
    const normalizedEmail = input.email.trim().toLowerCase();

    const user = await authUoW.withUsersRead((repos) =>
      repos.users.findByEmail(normalizedEmail),
    );

    if (user === null) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Invalid email or password');
    }

    const isPasswordValid = await deps.passwordHasher.verify(input.password, user.passwordHash);
    if (!isPasswordValid) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Invalid email or password');
    }

    if (!user.active) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw forbiddenError('User account is inactive');
    }

    const session = prepareRefreshSession(deps.tokenAdapter, deps.refreshTokenTtlSeconds, now);

    await authUoW.withRefreshTokens((repos) => {
      persistRefreshSession(repos.refreshTokens, user.id, session);
    });

    return buildAuthResponse(deps.tokenAdapter, user, session.generatedRefresh.rawToken);
  };
};
