import type { IncomingMessage, ServerResponse } from 'node:http';
import { allMigrations } from '../migrations/index.ts';
import type { ClearAuthCookieConfig } from './adapters/cookies.ts';
import { createHlsDispatcher, type HlsDispatcher } from './adapters/hls-dispatcher.ts';
import { createPasswordHasherAdapter } from './adapters/password-hasher.ts';
import { createStorageAdapter, type StorageAdapter } from './adapters/storage.ts';
import { createTokenAdapter } from './adapters/token.ts';
import type { EnvConfig } from './config/env.ts';
import { createRequestListener, createRouter, type Router } from './core/router/router.ts';
import { openDatabase } from './infra/db/connection.ts';
import { runMigrations } from './infra/db/migrator.ts';
import { createAppUnitOfWork, type AppUnitOfWork } from './infra/db/registry.ts';
import { seedAdminUser } from './infra/db/seed-admin.ts';
import { registerAssetsRoutes } from './modules/assets/index.ts';
import {
  createAuthMiddlewares,
  createCorsMiddleware,
  registerAuthRoutes,
  type AuthCookieSettings,
} from './modules/auth/index.ts';
import { registerCategoriesRoutes } from './modules/categories/index.ts';
import { registerCoursesRoutes } from './modules/courses/index.ts';
import { registerLessonsRoutes } from './modules/lessons/index.ts';
import { registerModulesRoutes } from './modules/modules/index.ts';
import { registerPlansRoutes } from './modules/plans/index.ts';
import { registerProgressRoutes } from './modules/progress/index.ts';
import { registerUsersRoutes } from './modules/users/routes.ts';

export interface AppOverrides {
  readonly hlsDispatcher?: HlsDispatcher;
}

export interface AppInstance {
  readonly config: EnvConfig;
  readonly router: Router;
  readonly listener: (req: IncomingMessage, res: ServerResponse) => void;
  readonly storage: StorageAdapter;
  readonly withUoW: AppUnitOfWork;
  readonly ensureReady: () => Promise<void>;
}

export const createApp = (config: EnvConfig, overrides?: AppOverrides): AppInstance => {
  const storage = createStorageAdapter(config.storagePath);
  const passwordHasher = createPasswordHasherAdapter({ pepper: config.passwordPepper });
  const tokenAdapter = createTokenAdapter({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSeconds: config.accessTokenTtlSeconds,
  });
  const hlsDispatcher = overrides?.hlsDispatcher ?? createHlsDispatcher();
  const withUoW = createAppUnitOfWork(config.dbPath);

  const cookieConfig: AuthCookieSettings = Object.freeze({
    accessTokenTtlSeconds: config.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: config.refreshTokenTtlSeconds,
    cookieSecure: config.cookieSecure,
    cookieSameSite: config.cookieSameSite,
  });

  const clearCookieConfig: ClearAuthCookieConfig = Object.freeze({
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
  });

  const corsMiddleware = createCorsMiddleware(config.corsOrigin);
  const authMiddlewares = createAuthMiddlewares(tokenAdapter);

  const baseRouter = createRouter({
    isProduction: config.nodeEnv === 'production',
    globalMiddlewares: [corsMiddleware],
  });

  const routeRegistrations: readonly ((current: Router) => Router)[] = [
    (current: Router): Router =>
      registerAuthRoutes(current, {
        withUoW,
        passwordHasher,
        tokenAdapter,
        config: cookieConfig,
      }),
    (current: Router): Router =>
      registerUsersRoutes(current, {
        withUoW,
        passwordHasher,
        cookieConfig: clearCookieConfig,
        requireAuth: authMiddlewares.requireAuth,
        requireAdmin: authMiddlewares.requireAdmin,
      }),
    (current: Router): Router =>
      registerPlansRoutes(current, {
        withUoW,
        requireAuth: authMiddlewares.requireAuth,
        requireAdmin: authMiddlewares.requireAdmin,
      }),
    (current: Router): Router =>
      registerCategoriesRoutes(current, {
        withUoW,
        requireAuth: authMiddlewares.requireAuth,
        requireAdmin: authMiddlewares.requireAdmin,
      }),
    (current: Router): Router =>
      registerCoursesRoutes(current, {
        withUoW,
        requireAuth: authMiddlewares.requireAuth,
        requireAdmin: authMiddlewares.requireAdmin,
        optionalAuth: authMiddlewares.optionalAuth,
      }),
    (current: Router): Router =>
      registerModulesRoutes(current, {
        withUoW,
        requireAuth: authMiddlewares.requireAuth,
        requireAdmin: authMiddlewares.requireAdmin,
        optionalAuth: authMiddlewares.optionalAuth,
      }),
    (current: Router): Router =>
      registerLessonsRoutes(current, {
        withUoW,
        storage,
        hlsDispatcher,
        dbPath: config.dbPath,
        ffmpegPath: config.ffmpegPath,
        ffprobePath: config.ffprobePath,
        maxVideoUploadBytes: config.maxVideoUploadBytes,
        requireAuth: authMiddlewares.requireAuth,
        requireAdmin: authMiddlewares.requireAdmin,
        optionalAuth: authMiddlewares.optionalAuth,
      }),
    (current: Router): Router =>
      registerProgressRoutes(current, {
        withUoW,
        requireAuth: authMiddlewares.requireAuth,
      }),
    (current: Router): Router =>
      registerAssetsRoutes(current, {
        storage,
        requireAuth: authMiddlewares.requireAuth,
      }),
  ];

  const router = routeRegistrations.reduce(
    (currentRouter, register) => register(currentRouter),
    baseRouter,
  );
  const listener = createRequestListener(router);

  const ensureReady = async (): Promise<void> => {
    await storage.ensureDirectories();

    const db = openDatabase(config.dbPath);
    try {
      runMigrations(db, allMigrations);
    } finally {
      if (db.isOpen) {
        db.close();
      }
    }

    await seedAdminUser(withUoW, passwordHasher, {
      email: config.adminEmail,
      username: config.adminUsername,
      password: config.adminPassword,
    });
  };

  return Object.freeze({
    config,
    router,
    listener,
    storage,
    withUoW,
    ensureReady,
  });
};
