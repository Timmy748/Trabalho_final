import type { TokenAdapter } from '../../../adapters/token.js';
import type { UnitOfWork } from '../../../infra/db/uow.js';
import { forbiddenError, unauthorizedError } from '../../../shared/errors.js';
import { isTimestampAfter } from '../../../shared/time.js';
import {
  toAuthUnitOfWork,
  type AuthRepositoryRegistry,
  type AuthResponseDto,
  type RefreshInput,
} from '../dtos.js';
import { buildAuthResponse, persistRefreshSession, prepareRefreshSession } from './session.js';

export interface RefreshUseCaseDeps<
  TRegistry extends AuthRepositoryRegistry = AuthRepositoryRegistry,
> {
  readonly withUoW: UnitOfWork<TRegistry>;
  readonly tokenAdapter: TokenAdapter;
  readonly refreshTokenTtlSeconds: number;
  readonly now?: () => Date;
}

export type RefreshUseCase = (input: RefreshInput) => Promise<AuthResponseDto>;

/**
 * Validates and rotates a refresh token atomically inside a UoW transaction,
 * revoking the presented token and issuing a fresh access/refresh token pair.
 */
export const createRefreshUseCase = <TRegistry extends AuthRepositoryRegistry>(
  deps: RefreshUseCaseDeps<TRegistry>,
): RefreshUseCase => {
  const now = deps.now ?? ((): Date => new Date());
  const authUoW = toAuthUnitOfWork(deps.withUoW);

  return async (input: RefreshInput): Promise<AuthResponseDto> => {
    const rawToken = input.refreshToken.trim();
    if (rawToken === '') {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unauthorizedError('Refresh token is required');
    }

    const incomingTokenHash = deps.tokenAdapter.hashRefreshToken(rawToken);
    const session = prepareRefreshSession(deps.tokenAdapter, deps.refreshTokenTtlSeconds, now);

    const user = await authUoW.withUsersAndTokens((repos) => {
      const existing = repos.refreshTokens.findByTokenHash(incomingTokenHash);
      if (existing === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw unauthorizedError('Invalid refresh token');
      }

      if (existing.revoked) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw unauthorizedError('Refresh token has been revoked');
      }

      if (!isTimestampAfter(existing.expiresAt, session.nowIso)) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw unauthorizedError('Refresh token has expired');
      }

      const foundUser = repos.users.findById(existing.userId);
      if (foundUser === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw unauthorizedError('User account not found');
      }

      if (!foundUser.active) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw forbiddenError('User account is inactive');
      }

      repos.refreshTokens.revokeById(existing.id);
      persistRefreshSession(repos.refreshTokens, foundUser.id, session);

      return foundUser;
    });

    return buildAuthResponse(deps.tokenAdapter, user, session.generatedRefresh.rawToken);
  };
};
