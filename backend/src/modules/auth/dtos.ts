import type { DatabaseSync } from 'node:sqlite';
import type { CookieSameSite } from '../../config/env.ts';
import type { RepositoryRegistry, UnitOfWork } from '../../infra/db/uow.ts';

export interface AuthUser {
  readonly userId: number;
  readonly role: string;
  readonly email: string;
}

export interface AuthState {
  readonly auth: AuthUser;
}

export interface OptionalAuthState {
  readonly auth?: AuthUser | undefined;
}

export interface UserAuthRecord {
  readonly id: number;
  readonly email: string;
  readonly username: string;
  readonly passwordHash: string;
  readonly profilePicture: string | null;
  readonly preferences: Readonly<Record<string, unknown>>;
  readonly role: string;
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RefreshTokenRecord {
  readonly id: number;
  readonly tokenHash: string;
  readonly userId: number;
  readonly revoked: boolean;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface CreateAuthUserInput {
  readonly email: string;
  readonly username: string;
  readonly passwordHash: string;
  readonly role: string;
  readonly nowIso: string;
}

export interface AuthUsersPort {
  readonly findByEmail: (email: string) => UserAuthRecord | null;
  readonly findById: (id: number) => UserAuthRecord | null;
  readonly createUser: (input: CreateAuthUserInput) => UserAuthRecord;
}

export interface CreateRefreshTokenInput {
  readonly tokenHash: string;
  readonly userId: number;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface RefreshTokensRepository {
  readonly create: (input: CreateRefreshTokenInput) => RefreshTokenRecord;
  readonly findByTokenHash: (tokenHash: string) => RefreshTokenRecord | null;
  readonly revokeById: (id: number) => void;
  readonly revokeAllForUser: (userId: number) => void;
}

export interface AuthRepositoryRegistry extends RepositoryRegistry {
  readonly users: (db: DatabaseSync) => AuthUsersPort;
  readonly refreshTokens: (db: DatabaseSync) => RefreshTokensRepository;
}

export interface AuthUnitOfWork {
  readonly withUsersAndTokens: <TResult>(
    callback: (repos: {
      readonly users: AuthUsersPort;
      readonly refreshTokens: RefreshTokensRepository;
    }) => Promise<TResult> | TResult,
  ) => Promise<TResult>;
  readonly withUsersRead: <TResult>(
    callback: (repos: { readonly users: AuthUsersPort }) => Promise<TResult> | TResult,
  ) => Promise<TResult>;
  readonly withRefreshTokens: <TResult>(
    callback: (repos: {
      readonly refreshTokens: RefreshTokensRepository;
    }) => Promise<TResult> | TResult,
  ) => Promise<TResult>;
}

export const toAuthUnitOfWork = <TRegistry extends AuthRepositoryRegistry>(
  withUoW: UnitOfWork<TRegistry>,
): AuthUnitOfWork =>
  Object.freeze({
    withUsersAndTokens: <TResult>(
      callback: (repos: {
        readonly users: AuthUsersPort;
        readonly refreshTokens: RefreshTokensRepository;
      }) => Promise<TResult> | TResult,
    ): Promise<TResult> =>
      withUoW({ users: true, refreshTokens: true }, (repos) =>
        callback(
          repos as unknown as {
            readonly users: AuthUsersPort;
            readonly refreshTokens: RefreshTokensRepository;
          },
        ),
      ),
    withUsersRead: <TResult>(
      callback: (repos: { readonly users: AuthUsersPort }) => Promise<TResult> | TResult,
    ): Promise<TResult> =>
      withUoW({ repos: { users: true }, mode: 'read' }, (repos) =>
        callback(repos as unknown as { readonly users: AuthUsersPort }),
      ),
    withRefreshTokens: <TResult>(
      callback: (repos: {
        readonly refreshTokens: RefreshTokensRepository;
      }) => Promise<TResult> | TResult,
    ): Promise<TResult> =>
      withUoW({ refreshTokens: true }, (repos) =>
        callback(repos as unknown as { readonly refreshTokens: RefreshTokensRepository }),
      ),
  });

export interface PublicUserDto {
  readonly id: number;
  readonly email: string;
  readonly username: string;
  readonly profile_picture: string | null;
  readonly preferences: Readonly<Record<string, unknown>>;
  readonly role: string;
  readonly active: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface AuthResponseDto {
  readonly user: PublicUserDto;
  readonly access_token: string;
  readonly refresh_token: string;
}

export interface LogoutResponseDto {
  readonly ok: true;
}

export interface RegisterInput {
  readonly email: string;
  readonly username: string;
  readonly password: string;
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface RefreshInput {
  readonly refreshToken: string;
}

export interface LogoutInput {
  readonly userId: number;
  readonly refreshToken?: string | undefined;
}

export interface AuthCookieSettings {
  readonly accessTokenTtlSeconds: number;
  readonly refreshTokenTtlSeconds: number;
  readonly cookieSecure: boolean;
  readonly cookieSameSite: CookieSameSite;
}

export const toPublicUserDto = (user: UserAuthRecord): PublicUserDto =>
  Object.freeze({
    id: user.id,
    email: user.email,
    username: user.username,
    profile_picture: user.profilePicture,
    preferences: user.preferences,
    role: user.role,
    active: user.active,
    created_at: user.createdAt,
    updated_at: user.updatedAt,
  });
