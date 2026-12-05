import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { nowSaoPauloIso } from '../../shared/time.ts';

export interface Migration {
  readonly id: string;
  readonly dependsOn: string | null;
  readonly upgrade: (db: DatabaseSync) => void;
  readonly down: (db: DatabaseSync) => void;
}

export const migrate = (definition: Migration): Migration => Object.freeze({ ...definition });

const buildMigrationIndex = (
  migrations: readonly Migration[],
): ReadonlyMap<string, Migration> =>
  migrations.reduce<ReadonlyMap<string, Migration>>((acc, migration) => {
    if (migration.id.trim() === '') {
      throw new Error('Migration id must not be empty');
    }
    if (acc.has(migration.id)) {
      throw new Error(`Duplicate migration id: "${migration.id}"`);
    }
    return new Map([...acc, [migration.id, migration]]);
  }, new Map());

const validateDependencies = (
  migrations: readonly Migration[],
  byId: ReadonlyMap<string, Migration>,
): void => {
  migrations.forEach((migration) => {
    if (migration.dependsOn === migration.id) {
      throw new Error(`Cycle detected: migration "${migration.id}" depends on itself`);
    }
    if (migration.dependsOn !== null && !byId.has(migration.dependsOn)) {
      throw new Error(
        `Missing dependency: migration "${migration.id}" depends on unknown migration "${migration.dependsOn}"`,
      );
    }
  });
};

const buildChildrenMap = (
  migrations: readonly Migration[],
): ReadonlyMap<string, readonly Migration[]> =>
  migrations.reduce<ReadonlyMap<string, readonly Migration[]>>((acc, migration) => {
    if (migration.dependsOn === null) {
      return acc;
    }
    const existing = acc.get(migration.dependsOn) ?? [];
    return new Map([...acc, [migration.dependsOn, [...existing, migration]]]);
  }, new Map());

const traverseTopologically = (
  queue: readonly Migration[],
  childrenByParent: ReadonlyMap<string, readonly Migration[]>,
  visited: ReadonlySet<string>,
  ordered: readonly Migration[],
): readonly Migration[] => {
  if (queue.length === 0) {
    return ordered;
  }
  const [current, ...rest] = queue;
  if (current === undefined) {
    return ordered;
  }
  if (visited.has(current.id)) {
    throw new Error(`Cycle detected involving migration "${current.id}"`);
  }
  const nextVisited = new Set([...visited, current.id]);
  const children = childrenByParent.get(current.id) ?? [];
  return traverseTopologically(
    [...rest, ...children],
    childrenByParent,
    nextVisited,
    [...ordered, current],
  );
};

/**
 * Validates migration integrity (unique IDs, single root, no missing dependencies,
 * and no cycles) and returns migrations ordered topologically from root to leaf.
 */
export const orderMigrations = (migrations: readonly Migration[]): readonly Migration[] => {
  if (migrations.length === 0) {
    return Object.freeze([]);
  }

  const byId = buildMigrationIndex(migrations);
  validateDependencies(migrations, byId);

  const roots = migrations.filter((migration) => migration.dependsOn === null);
  if (roots.length === 0) {
    throw new Error(
      'Cycle or missing root migration: expected exactly one migration with dependsOn: null',
    );
  }
  if (roots.length > 1) {
    const rootIds = roots.map((root) => root.id).join(', ');
    throw new Error(`Multiple root migrations found (dependsOn: null): ${rootIds}`);
  }

  const childrenByParent = buildChildrenMap(migrations);
  const ordered = traverseTopologically(roots, childrenByParent, new Set(), []);

  if (ordered.length !== migrations.length) {
    const visitedIds = new Set(ordered.map((migration) => migration.id));
    const unreachableIds = migrations
      .filter((migration) => !visitedIds.has(migration.id))
      .map((migration) => migration.id)
      .join(', ');
    throw new Error(`Cycle detected in migrations involving: ${unreachableIds}`);
  }

  return Object.freeze(ordered);
};

const ensureMigrationsTable = (db: DatabaseSync): void => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
};

const extractMigrationId = (row: Readonly<Record<string, SQLOutputValue>>): string => {
  const id = row.id;
  if (typeof id !== 'string') {
    throw new Error('Corrupted _migrations table: expected string id');
  }
  return id;
};

export const getAppliedMigrationIds = (db: DatabaseSync): readonly string[] => {
  ensureMigrationsTable(db);
  const rows = db.prepare('SELECT id FROM _migrations ORDER BY rowid ASC').all();
  return Object.freeze(rows.map((row) => extractMigrationId(row)));
};

const runInTransaction = <T>(db: DatabaseSync, action: () => T): T => {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = action();
    db.exec('COMMIT;');
    return result;
  } catch (error: unknown) {
    if (db.isTransaction) {
      db.exec('ROLLBACK;');
    }
    throw error;
  }
};

/**
 * Validates the migration chain and applies all pending migrations inside
 * individual transactions, recording `applied_at` in America/Sao_Paulo ISO-8601.
 */
export const runMigrations = (
  db: DatabaseSync,
  migrations: readonly Migration[],
): readonly string[] => {
  const ordered = orderMigrations(migrations);
  ensureMigrationsTable(db);

  const appliedSet = new Set(getAppliedMigrationIds(db));
  const pending = ordered.filter((migration) => !appliedSet.has(migration.id));
  const insertStmt = db.prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)');

  const appliedNow = pending.map((migration) => {
    runInTransaction(db, () => {
      migration.upgrade(db);
      insertStmt.run(migration.id, nowSaoPauloIso());
    });
    return migration.id;
  });

  return Object.freeze(appliedNow);
};

const rollbackSingleMigration = (db: DatabaseSync, migration: Migration): string => {
  const deleteStmt = db.prepare('DELETE FROM _migrations WHERE id = ?');
  runInTransaction(db, () => {
    migration.down(db);
    deleteStmt.run(migration.id);
  });
  return migration.id;
};

/**
 * Rolls back the most recently applied migration inside a transaction.
 */
export const rollbackLastMigration = (
  db: DatabaseSync,
  migrations: readonly Migration[],
): string | null => {
  const ordered = orderMigrations(migrations);
  const byId = new Map(ordered.map((migration) => [migration.id, migration] as const));
  const appliedIds = getAppliedMigrationIds(db);
  const lastId = appliedIds.at(-1);

  if (lastId === undefined) {
    return null;
  }

  const migration = byId.get(lastId);
  if (migration === undefined) {
    throw new Error(`Cannot rollback unknown migration "${lastId}"`);
  }

  return rollbackSingleMigration(db, migration);
};

/**
 * Rolls back all applied migrations in reverse application order, each inside a transaction.
 */
export const rollbackAllMigrations = (
  db: DatabaseSync,
  migrations: readonly Migration[],
): readonly string[] => {
  const ordered = orderMigrations(migrations);
  const byId = new Map(ordered.map((migration) => [migration.id, migration] as const));
  const appliedReversed = [...getAppliedMigrationIds(db)].reverse();

  const targetMigrations = appliedReversed.map((id) => {
    const migration = byId.get(id);
    if (migration === undefined) {
      throw new Error(`Cannot rollback unknown migration "${id}"`);
    }
    return migration;
  });

  return Object.freeze(
    targetMigrations.map((migration) => rollbackSingleMigration(db, migration)),
  );
};
