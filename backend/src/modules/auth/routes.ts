import type { PasswordHasherAdapter } from '../../adapters/password-hasher.ts';
import {
  REFRESH_TOKEN_COOKIE,
  parseCookies,
  serializeAuthCookies,
  serializeClearAuthCookies,
  type AuthCookieConfig,
  type ClearAuthCookieConfig,
  type TokenAdapter,
} from '../../adapters/token.ts';
import { post, type Router } from '../../core/router/router.ts';
import type { UnitOfWork } from '../../infra/db/uow.ts';
import { unauthorizedError } from '../../shared/errors.ts';
import type {
  AuthCookieSettings,
  AuthRepositoryRegistry,
  AuthState,
} from './dtos.ts';
import { createAuthMiddlewares } from './middlewares.ts';
import { loginBodySchema, refreshBodySchema, registerBodySchema } from './schemas.ts';
import { createLoginUseCase } from './use-cases/login.ts';
import { createLogoutUseCase } from './use-cases/logout.ts';
import { createRefreshUseCase } from './use-cases/refresh.ts';
import { createRegisterUseCase } from './use-cases/register.ts';

export interface AuthRoutesDeps<
  TRegistry extends AuthRepositoryRegistry = AuthRepositoryRegistry,
> {
  readonly withUoW: UnitOfWork<TRegistry>;
  readonly passwordHasher: PasswordHasherAdapter;
  readonly tokenAdapter: TokenAdapter;
  readonly config: AuthCookieSettings;
  readonly now?: () => Date;
}

const buildAuthCookieConfig = (settings: AuthCookieSettings): AuthCookieConfig => ({
  accessTokenMaxAgeSeconds: settings.accessTokenTtlSeconds,
  refreshTokenMaxAgeSeconds: settings.refreshTokenTtlSeconds,
  secure: settings.cookieSecure,
  sameSite: settings.cookieSameSite,
});

const buildClearCookieConfig = (settings: AuthCookieSettings): ClearAuthCookieConfig => ({
  secure: settings.cookieSecure,
  sameSite: settings.cookieSameSite,
});

const extractRefreshTokenFromRequest = (
  bodyToken: string | undefined,
  cookieHeader: string | undefined,
): string | undefined => {
  if (bodyToken !== undefined && bodyToken.trim() !== '') {
    return bodyToken.trim();
  }
  const cookies = parseCookies(cookieHeader);
  const cookieToken = cookies[REFRESH_TOKEN_COOKIE];
  if (cookieToken !== undefined && cookieToken.trim() !== '') {
    return cookieToken.trim();
  }
  return undefined;
};

/**
 * Registers all `/auth` endpoints onto an immutable Router and returns the updated Router.
 */
export const registerAuthRoutes = <TRegistry extends AuthRepositoryRegistry>(
  router: Router,
  deps: AuthRoutesDeps<TRegistry>,
): Router => {
  const { requireAuth } = createAuthMiddlewares(deps.tokenAdapter);
  const authCookieConfig = buildAuthCookieConfig(deps.config);
  const clearCookieConfig = buildClearCookieConfig(deps.config);

  const registerUseCase = createRegisterUseCase({
    withUoW: deps.withUoW,
    passwordHasher: deps.passwordHasher,
    tokenAdapter: deps.tokenAdapter,
    refreshTokenTtlSeconds: deps.config.refreshTokenTtlSeconds,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });

  const loginUseCase = createLoginUseCase({
    withUoW: deps.withUoW,
    passwordHasher: deps.passwordHasher,
    tokenAdapter: deps.tokenAdapter,
    refreshTokenTtlSeconds: deps.config.refreshTokenTtlSeconds,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });

  const refreshUseCase = createRefreshUseCase({
    withUoW: deps.withUoW,
    tokenAdapter: deps.tokenAdapter,
    refreshTokenTtlSeconds: deps.config.refreshTokenTtlSeconds,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });

  const logoutUseCase = createLogoutUseCase({
    withUoW: deps.withUoW,
    tokenAdapter: deps.tokenAdapter,
  });

  const withRegister = post(router, '/auth/register', {
    bodySchema: registerBodySchema,
    handler: async (ctx) => {
      const result = await registerUseCase(ctx.body);
      const cookies = serializeAuthCookies(
        { accessToken: result.access_token, refreshToken: result.refresh_token },
        authCookieConfig,
      );
      return {
        status: 201,
        cookies,
        body: result,
      };
    },
  });

  const withLogin = post(withRegister, '/auth/login', {
    bodySchema: loginBodySchema,
    handler: async (ctx) => {
      const result = await loginUseCase(ctx.body);
      const cookies = serializeAuthCookies(
        { accessToken: result.access_token, refreshToken: result.refresh_token },
        authCookieConfig,
      );
      return {
        status: 200,
        cookies,
        body: result,
      };
    },
  });

  const withRefresh = post(withLogin, '/auth/refresh', {
    rawBody: false,
    bodySchema: refreshBodySchema,
    handler: async (ctx) => {
      const refreshToken = extractRefreshTokenFromRequest(
        ctx.body.refresh_token,
        ctx.request.headers.cookie,
      );
      if (refreshToken === undefined) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw unauthorizedError('Refresh token is required');
      }

      const result = await refreshUseCase({ refreshToken });
      const cookies = serializeAuthCookies(
        { accessToken: result.access_token, refreshToken: result.refresh_token },
        authCookieConfig,
      );
      return {
        status: 200,
        cookies,
        body: result,
      };
    },
  });

  const withLogout = post<undefined, undefined, typeof refreshBodySchema, AuthState>(
    withRefresh,
    '/auth/logout',
    {
      rawBody: false,
      bodySchema: refreshBodySchema,
      middlewares: [requireAuth],
      handler: async (ctx) => {
        const refreshToken = extractRefreshTokenFromRequest(
          ctx.body.refresh_token,
          ctx.request.headers.cookie,
        );
        const result = await logoutUseCase({
          userId: ctx.state.auth.userId,
          ...(refreshToken !== undefined ? { refreshToken } : {}),
        });
        const cookies = serializeClearAuthCookies(clearCookieConfig);
        return {
          status: 200,
          cookies,
          body: result,
        };
      },
    },
  );

  return withLogout;
};
