import type { IncomingMessage, ServerResponse } from 'node:http';
import { allMigrations } from '../migrations/index.js';
import type { ClearAuthCookieConfig } from './adapters/cookies.js';
import { createHlsDispatcher, type HlsDispatcher } from './adapters/hls-dispatcher.js';
import { createPasswordHasherAdapter } from './adapters/password-hasher.js';
import { createStorageAdapter, type StorageAdapter } from './adapters/storage.js';
import { createTokenAdapter } from './adapters/token.js';
import type { EnvConfig } from './config/env.js';
import { createRequestListener, createRouter, type Router } from './core/router/router.js';
import { openDatabase } from './infra/db/connection.js';
import { runMigrations } from './infra/db/migrator.js';
import { createAppUnitOfWork, type AppUnitOfWork } from './infra/db/registry.js';
import { seedAdminUser } from './infra/db/seed-admin.js';
import {
  createAuthMiddlewares,
  createCorsMiddleware,
  registerAuthRoutes,
  type AuthCookieSettings,
} from './modules/auth/index.js';
import { registerCategoriesRoutes } from './modules/categories/index.js';
import { registerCoursesRoutes } from './modules/courses/index.js';
import { registerLessonsRoutes } from './modules/lessons/index.js';
import { registerModulesRoutes } from './modules/modules/index.js';
import { registerPlansRoutes } from './modules/plans/index.js';
import { registerProgressRoutes } from './modules/progress/index.js';
import { registerUsersRoutes } from './modules/users/routes.js';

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

/**
 * Composes all adapters, Unit of Work, CORS/auth middlewares, and all 8 HTTP route modules
 * into an immutable `AppInstance` ready to handle HTTP requests.
 */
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
