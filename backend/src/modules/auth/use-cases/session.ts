import type { GeneratedRefreshToken, TokenAdapter } from '../../../adapters/token.js';
import { addSecondsSaoPauloIso, toSaoPauloIso } from '../../../shared/time.js';
import {
  toPublicUserDto,
  type AuthResponseDto,
  type RefreshTokensRepository,
  type UserAuthRecord,
} from '../dtos.js';

export interface PreparedRefreshSession {
  readonly generatedRefresh: GeneratedRefreshToken;
  readonly nowIso: string;
  readonly expiresAtIso: string;
}

export const prepareRefreshSession = (
  tokenAdapter: TokenAdapter,
  refreshTokenTtlSeconds: number,
  now: () => Date,
): PreparedRefreshSession => {
  const nowDate = now();
  return Object.freeze({
    generatedRefresh: tokenAdapter.generateRefreshToken(),
    nowIso: toSaoPauloIso(nowDate),
    expiresAtIso: addSecondsSaoPauloIso(nowDate, refreshTokenTtlSeconds),
  });
};

export const persistRefreshSession = (
  refreshTokens: RefreshTokensRepository,
  userId: number,
  session: PreparedRefreshSession,
): void => {
  refreshTokens.create({
    tokenHash: session.generatedRefresh.tokenHash,
    userId,
    expiresAt: session.expiresAtIso,
    createdAt: session.nowIso,
  });
};

export const buildAuthResponse = async (
  tokenAdapter: TokenAdapter,
  user: UserAuthRecord,
  rawRefreshToken: string,
): Promise<AuthResponseDto> => {
  const accessToken = await tokenAdapter.signAccessToken({
    sub: user.id,
    role: user.role,
    email: user.email,
  });

  return Object.freeze({
    user: toPublicUserDto(user),
    access_token: accessToken,
    refresh_token: rawRefreshToken,
  });
};
