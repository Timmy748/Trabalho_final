import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createPasswordHasherAdapter,
  type PasswordHasherAdapter,
} from '../../adapters/password-hasher.js';
import { loadEnvConfig } from '../../config/env.js';
import type { UserEntity } from '../../modules/users/dtos.js';
import type { UsersRepository } from '../../modules/users/repository.js';
import { nowSaoPauloIso } from '../../shared/time.js';
import { createAppUnitOfWork } from './registry.js';
import type { UoWTransactionMode } from './uow.js';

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

/**
 * Idempotently bootstraps the initial admin user from configuration.
 * Checks `findByEmail(config.email)` first and inserts only if absent.
 */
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

export const executeSeedAdminCli = async (): Promise<SeedAdminUserResult> => {
  const env = loadEnvConfig();
  const withUoW = createAppUnitOfWork(env.dbPath);
  const passwordHasher = createPasswordHasherAdapter({ pepper: env.passwordPepper });

  return seedAdminUser(withUoW, passwordHasher, {
    email: env.adminEmail,
    username: env.adminUsername,
    password: env.adminPassword,
  });
};

const isDirectExecution = (): boolean => {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href;
};

if (isDirectExecution()) {
  void executeSeedAdminCli()
    .then((result) => {
      const status = result.created ? 'Created' : 'Already exists';
      console.log(`${status}: admin user ${result.user.email} (id=${result.user.id})`);
    })
    .catch((error: unknown) => {
      console.error('Failed to seed admin user:', error);
      process.exit(1);
    });
}
