import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './connection.ts';

export type RepositoryFactory<TRepo = unknown> = (db: DatabaseSync) => TRepo;

export type RepositoryRegistry = Readonly<Record<string, RepositoryFactory>>;

export type RepoSelection<TRegistry extends RepositoryRegistry> = {
  readonly [K in keyof TRegistry]?: true;
};

export type SelectedRepos<
  TRegistry extends RepositoryRegistry,
  TSelection extends RepoSelection<TRegistry>,
> = {
  readonly [K in keyof TSelection as TSelection[K] extends true
    ? K extends keyof TRegistry
      ? K
      : never
    : never]: K extends keyof TRegistry ? ReturnType<TRegistry[K]> : never;
};

export type UoWTransactionMode = 'read' | 'immediate';

export interface UoWOptions<
  TRegistry extends RepositoryRegistry,
  TSelection extends RepoSelection<TRegistry>,
> {
  readonly repos: TSelection;
  readonly mode?: UoWTransactionMode;
}

export interface CreateUnitOfWorkDeps {
  readonly openDb?: (dbPath: string) => DatabaseSync;
}

export type UnitOfWork<TRegistry extends RepositoryRegistry> = <
  TSelection extends RepoSelection<TRegistry>,
  TResult,
>(
  selectionOrOptions: TSelection | UoWOptions<TRegistry, TSelection>,
  callback: (repos: SelectedRepos<TRegistry, TSelection>) => Promise<TResult> | TResult,
) => Promise<TResult>;

const isUoWOptions = <
  TRegistry extends RepositoryRegistry,
  TSelection extends RepoSelection<TRegistry>,
>(
  value: TSelection | UoWOptions<TRegistry, TSelection>,
): value is UoWOptions<TRegistry, TSelection> => {
  const candidate: unknown = (value as Readonly<Record<string, unknown>>).repos;
  return typeof candidate === 'object' && candidate !== null;
};

const normalizeOptions = <
  TRegistry extends RepositoryRegistry,
  TSelection extends RepoSelection<TRegistry>,
>(
  selectionOrOptions: TSelection | UoWOptions<TRegistry, TSelection>,
): { readonly selection: TSelection; readonly mode: UoWTransactionMode } => {
  if (isUoWOptions(selectionOrOptions)) {
    return {
      selection: selectionOrOptions.repos,
      mode: selectionOrOptions.mode ?? 'immediate',
    };
  }
  return {
    selection: selectionOrOptions,
    mode: 'immediate',
  };
};

const instantiateSelectedRepos = <
  TRegistry extends RepositoryRegistry,
  TSelection extends RepoSelection<TRegistry>,
>(
  db: DatabaseSync,
  registry: TRegistry,
  selection: TSelection,
): SelectedRepos<TRegistry, TSelection> => {
  const entries = Object.entries(selection).flatMap(([key, enabled]) => {
    if (enabled !== true) {
      return [];
    }
    const factory = registry[key];
    if (factory === undefined) {
      throw new Error(`Unknown repository "${key}" requested in Unit of Work`);
    }
    return [[key, factory(db)] as const];
  });

  return Object.freeze(Object.fromEntries(entries)) as SelectedRepos<TRegistry, TSelection>;
};

const safeRollback = (db: DatabaseSync): void => {
  if (!db.isTransaction) {
    return;
  }
  try {
    db.exec('ROLLBACK;');
  } catch {
    // Preserve the original error if rollback fails or transaction already ended.
  }
};

/**
 * Creates a functional Unit of Work (`withUoW`) bound to a SQLite database path
 * and a typed repository registry.
 *
 * Each `withUoW` call opens a connection, starts a transaction (`BEGIN` or `BEGIN IMMEDIATE`),
 * instantiates only the requested repositories on that connection, commits on success,
 * rolls back on error, and guarantees `db.close()` in `finally`.
 */
export const createUnitOfWork = <TRegistry extends RepositoryRegistry>(
  dbPath: string,
  registry: TRegistry,
  deps?: CreateUnitOfWorkDeps,
): UnitOfWork<TRegistry> => {
  const openDb = deps?.openDb ?? openDatabase;

  return async <TSelection extends RepoSelection<TRegistry>, TResult>(
    selectionOrOptions: TSelection | UoWOptions<TRegistry, TSelection>,
    callback: (repos: SelectedRepos<TRegistry, TSelection>) => Promise<TResult> | TResult,
  ): Promise<TResult> => {
    const { selection, mode } = normalizeOptions(selectionOrOptions);
    const beginSql = mode === 'read' ? 'BEGIN;' : 'BEGIN IMMEDIATE;';
    const db = openDb(dbPath);

    try {
      db.exec(beginSql);
      const repos = instantiateSelectedRepos(db, registry, selection);
      const result = await callback(repos);
      db.exec('COMMIT;');
      return result;
    } catch (error: unknown) {
      safeRollback(db);
      throw error;
    } finally {
      if (db.isOpen) {
        db.close();
      }
    }
  };
};
