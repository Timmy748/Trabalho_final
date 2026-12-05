import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createPasswordHasherAdapter,
  type PasswordHasherAdapter,
} from '../../adapters/password-hasher.ts';
import { loadEnvConfig } from '../../config/env.ts';
import type { UserEntity } from '../../modules/users/dtos.ts';
import type { UsersRepository } from '../../modules/users/repository.ts';
import { nowSaoPauloIso } from '../../shared/time.ts';
import { createAppUnitOfWork } from './registry.ts';
import { seedCatalogIfEmpty, type SeedCatalogResult } from './seed-catalog.ts';
import type { UoWTransactionMode } from './uow.ts';

export interface SeedAdminUserConfig {
  readonly email: string;
  readonly username: string;
  readonly password: string;
}

export interface SeedAdminUserResult {
  readonly created: boolean;
  readonly user: UserEntity;
}

export type SeedAdminUnitOfWork = <TResult>(
  selectionOrOptions:
    | { readonly users: true }
    | {
        readonly repos: { readonly users: true };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: { readonly users: UsersRepository }) => Promise<TResult> | TResult,
) => Promise<TResult>;

export const seedAdminUser = async (
  withUoW: SeedAdminUnitOfWork,
  passwordHasher: PasswordHasherAdapter,
  config: SeedAdminUserConfig,
  now: () => Date = (): Date => new Date(),
): Promise<SeedAdminUserResult> => {
  const normalizedEmail = config.email.trim().toLowerCase();
  const trimmedUsername = config.username.trim();

  if (normalizedEmail === '') {
    throw new Error('Admin seed email must not be empty');
  }
  if (trimmedUsername === '') {
    throw new Error('Admin seed username must not be empty');
  }
  if (config.password === '') {
    throw new Error('Admin seed password must not be empty');
  }

  const existing = await withUoW({ repos: { users: true }, mode: 'read' }, (repos) =>
    repos.users.findByEmail(normalizedEmail),
  );
  if (existing !== null) {
    return Object.freeze({ created: false, user: existing });
  }

  const passwordHash = await passwordHasher.hash(config.password);
  const nowIso = nowSaoPauloIso(now());

  return withUoW({ users: true }, (repos) => {
    const concurrentExisting = repos.users.findByEmail(normalizedEmail);
    if (concurrentExisting !== null) {
      return Object.freeze({ created: false, user: concurrentExisting });
    }

    const legacyAdmin =
      normalizedEmail !== 'admin@example.com' ? repos.users.findByEmail('admin@example.com') : null;
    if (legacyAdmin !== null && legacyAdmin.role === 'admin') {
      const updatedUser = repos.users.updateAdminCredentials(legacyAdmin.id, {
        email: normalizedEmail,
        passwordHash,
        updatedAt: nowIso,
      });
      if (updatedUser !== null) {
        return Object.freeze({ created: false, user: updatedUser });
      }
    }

    const createdUser = repos.users.createUser({
      email: normalizedEmail,
      username: trimmedUsername,
      passwordHash,
      role: 'admin',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    return Object.freeze({ created: true, user: createdUser });
  });
};

export interface SeedCliResult {
  readonly admin: SeedAdminUserResult;
  readonly catalog: SeedCatalogResult;
}

export const executeSeedAdminCli = async (): Promise<SeedCliResult> => {
  const env = loadEnvConfig();
  const withUoW = createAppUnitOfWork(env.dbPath);
  const passwordHasher = createPasswordHasherAdapter({ pepper: env.passwordPepper });

  const admin = await seedAdminUser(withUoW, passwordHasher, {
    email: env.adminEmail,
    username: env.adminUsername,
    password: env.adminPassword,
  });
  const catalog = await seedCatalogIfEmpty(withUoW, undefined, {
    storagePath: env.storagePath,
    ffmpegPath: env.ffmpegPath,
    ffprobePath: env.ffprobePath,
  });

  return Object.freeze({ admin, catalog });
};

const isDirectExecution = (): boolean => {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href;
};

if (isDirectExecution()) {
  void executeSeedAdminCli()
    .then((result) => {
      const adminStatus = result.admin.created ? 'Created' : 'Already exists';
      console.log(
        `${adminStatus}: admin user ${result.admin.user.email} (id=${result.admin.user.id})`,
      );
      const catalogStatus = result.catalog.seeded
        ? `Seeded catalog (${result.catalog.plansCount} plans, ${result.catalog.coursesCount} courses, ${result.catalog.lessonsCount} lessons)`
        : 'Catalog already populated';
      console.log(catalogStatus);
    })
    .catch((error: unknown) => {
      console.error('Failed to seed database:', error);
      process.exit(1);
    });
}
