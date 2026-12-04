import type { TokenAdapter } from '../../../adapters/token.js';
import type { UnitOfWork } from '../../../infra/db/uow.js';
import {
  toAuthUnitOfWork,
  type AuthRepositoryRegistry,
  type LogoutInput,
  type LogoutResponseDto,
} from '../dtos.js';

export interface LogoutUseCaseDeps<
  TRegistry extends AuthRepositoryRegistry = AuthRepositoryRegistry,
> {
  readonly withUoW: UnitOfWork<TRegistry>;
  readonly tokenAdapter: TokenAdapter;
}

export type LogoutUseCase = (input: LogoutInput) => Promise<LogoutResponseDto>;

/**
 * Revokes the presented refresh token (if present and owned by the authenticated user)
 * inside a UoW transaction.
 */
export const createLogoutUseCase = <TRegistry extends AuthRepositoryRegistry>(
  deps: LogoutUseCaseDeps<TRegistry>,
): LogoutUseCase => {
  const authUoW = toAuthUnitOfWork(deps.withUoW);

  return async (input: LogoutInput): Promise<LogoutResponseDto> => {
    const rawToken = input.refreshToken?.trim();

    if (rawToken !== undefined && rawToken !== '') {
      const tokenHash = deps.tokenAdapter.hashRefreshToken(rawToken);
      await authUoW.withRefreshTokens((repos) => {
        const existing = repos.refreshTokens.findByTokenHash(tokenHash);
        if (existing !== null && existing.userId === input.userId && !existing.revoked) {
          repos.refreshTokens.revokeById(existing.id);
        }
      });
    }

    return Object.freeze({ ok: true as const });
  };
};
