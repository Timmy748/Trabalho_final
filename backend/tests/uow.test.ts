import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/infra/db/connection.ts';
import {
  fromBool,
  isSqliteForeignKeyError,
  isSqliteUniqueConstraintError,
  parseJsonColumn,
  toBool,
  toPositiveInt,
} from '../src/infra/db/helpers.ts';
import { createUnitOfWork } from '../src/infra/db/uow.ts';

interface ItemRow {
  readonly id: number;
  readonly name: string;
}

const createItemsRepo = (
  db: DatabaseSync,
): {
  readonly insert: (name: string) => number;
  readonly list: () => readonly ItemRow[];
} => ({
  insert: (name: string): number => {
    const result = db.prepare('INSERT INTO items (name) VALUES (?)').run(name);
    return Number(result.lastInsertRowid);
  },
  list: (): readonly ItemRow[] =>
    db
      .prepare('SELECT id, name FROM items ORDER BY id ASC')
      .all()
      .map((row) => ({
        id: Number(row.id),
        name: String(row.name),
      })),
});

const createAuditRepo = (
  db: DatabaseSync,
): {
  readonly countItems: () => number;
  readonly record: (action: string) => void;
  readonly listActions: () => readonly string[];
} => ({
  countItems: (): number => {
    const row = db.prepare('SELECT COUNT(*) AS count FROM items').get();
    return Number(row?.count ?? 0);
  },
  record: (action: string): void => {
    db.prepare('INSERT INTO audit_log (action) VALUES (?)').run(action);
  },
  listActions: (): readonly string[] =>
    db
      .prepare('SELECT action FROM audit_log ORDER BY id ASC')
      .all()
      .map((row) => String(row.action)),
});

const setupSchema = (dbPath: string): void => {
  const db = openDatabase(dbPath);
  try {
    db.exec(`
      CREATE TABLE items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE
      );
      CREATE TABLE audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL
      );
    `);
  } finally {
    db.close();
  }
};

describe('unit of work (uow)', () => {
  it('instantiates only requested repositories in a frozen object and shares one connection', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-uow-select-'));
    const dbPath = join(tempDir, 'uow.sqlite');
    setupSchema(dbPath);

    try {
      let itemsFactoryCalls = 0;
      let auditFactoryCalls = 0;
      let unusedFactoryCalls = 0;

      const registry = {
        items: (db: DatabaseSync): ReturnType<typeof createItemsRepo> => {
          itemsFactoryCalls += 1;
          return createItemsRepo(db);
        },
        audit: (db: DatabaseSync): ReturnType<typeof createAuditRepo> => {
          auditFactoryCalls += 1;
          return createAuditRepo(db);
        },
        unused: (_db: DatabaseSync): { readonly ping: () => string } => {
          unusedFactoryCalls += 1;
          return { ping: (): string => 'pong' };
        },
      };

      const withUoW = createUnitOfWork(dbPath, registry);

      await withUoW({ items: true }, (repos) => {
        assert.equal(Object.isFrozen(repos), true);
        assert.equal('items' in repos, true);
        assert.equal('audit' in repos, false);
        assert.equal('unused' in repos, false);

        // @ts-expect-error audit was not requested in selection
        assert.equal(repos.audit, undefined);

        repos.items.insert('first');
      });

      assert.equal(itemsFactoryCalls, 1);
      assert.equal(auditFactoryCalls, 0);
      assert.equal(unusedFactoryCalls, 0);

      // Verify multiple selected repos share the same transaction/connection
      await withUoW({ repos: { items: true, audit: true }, mode: 'immediate' }, (repos) => {
        repos.items.insert('second');
        const countInsideTx = repos.audit.countItems();
        assert.equal(countInsideTx, 2);
        repos.audit.record(`saw:${countInsideTx}`);
      });

      assert.equal(itemsFactoryCalls, 2);
      assert.equal(auditFactoryCalls, 1);
      assert.equal(unusedFactoryCalls, 0);

      const summary = await withUoW({ repos: { audit: true }, mode: 'read' }, (repos) =>
        repos.audit.listActions(),
      );
      assert.deepEqual(summary, ['saw:2']);

      await assert.rejects(
        // @ts-expect-error unknown repository key must be rejected by TypeScript
        () => withUoW({ nonexistent: true }, () => undefined),
        /Unknown repository "nonexistent"/,
      );
      await assert.rejects(
        // @ts-expect-error unknown repository key inside options.repos must be rejected by TypeScript
        () => withUoW({ repos: { nonexistent: true }, mode: 'read' }, () => undefined),
        /Unknown repository "nonexistent"/,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('commits writes across separate withUoW calls on a file-backed SQLite database', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-uow-commit-'));
    const dbPath = join(tempDir, 'uow.sqlite');
    setupSchema(dbPath);

    try {
      const withUoW = createUnitOfWork(dbPath, {
        items: createItemsRepo,
        audit: createAuditRepo,
      });

      const insertedId = await withUoW({ items: true, audit: true }, async (repos) => {
        await Promise.resolve();
        const id = repos.items.insert('persisted-item');
        repos.audit.record('created-persisted-item');
        return id;
      });

      assert.equal(insertedId, 1);

      const persisted = await withUoW({ repos: { items: true }, mode: 'read' }, (repos) =>
        repos.items.list(),
      );
      assert.deepEqual(persisted, [{ id: 1, name: 'persisted-item' }]);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rolls back automatically on error and rethrows the original error', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-uow-rollback-'));
    const dbPath = join(tempDir, 'uow.sqlite');
    setupSchema(dbPath);

    try {
      const withUoW = createUnitOfWork(dbPath, {
        items: createItemsRepo,
        audit: createAuditRepo,
      });

      const originalError = new Error('business rule failure');

      await assert.rejects(
        () =>
          withUoW({ items: true, audit: true }, async (repos) => {
            repos.items.insert('should-rollback');
            repos.audit.record('should-also-rollback');
            await Promise.resolve();
            throw originalError;
          }),
        (err: unknown) => err === originalError,
      );

      const snapshot = await withUoW({ repos: { items: true, audit: true }, mode: 'read' }, (repos) => ({
        items: repos.items.list(),
        actions: repos.audit.listActions(),
      }));

      assert.deepEqual(snapshot.items, []);
      assert.deepEqual(snapshot.actions, []);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('always closes the connection in finally across success, callback error, commit error, and rollback error', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-uow-close-'));
    const dbPath = join(tempDir, 'uow.sqlite');
    setupSchema(dbPath);

    try {
      // 1. Normal commit closes connection
      let capturedDb: DatabaseSync | null = null;
      let closeCalls = 0;

      const normalUoW = createUnitOfWork(
        dbPath,
        { items: createItemsRepo },
        {
          openDb: (path) => {
            const db = openDatabase(path);
            capturedDb = db;
            const origClose = db.close.bind(db);
            db.close = (): void => {
              closeCalls += 1;
              origClose();
            };
            return db;
          },
        },
      );

      await normalUoW({ items: true }, (repos) => {
        repos.items.insert('ok');
      });
      assert.equal(closeCalls, 1);
      assert.equal((capturedDb as DatabaseSync | null)?.isOpen, false);

      // 2. Callback failure closes connection
      closeCalls = 0;
      await assert.rejects(
        () =>
          normalUoW({ items: true }, () => {
            throw new Error('callback boom');
          }),
        /callback boom/,
      );
      assert.equal(closeCalls, 1);
      assert.equal((capturedDb as DatabaseSync | null)?.isOpen, false);

      // 3. COMMIT failure rolls back, rethrows COMMIT error, and still closes connection
      let commitFailCloseCalls = 0;
      let commitFailDb: DatabaseSync | null = null;
      const commitFailUoW = createUnitOfWork(
        dbPath,
        { items: createItemsRepo },
        {
          openDb: (path) => {
            const db = openDatabase(path);
            commitFailDb = db;
            const origExec = db.exec.bind(db);
            const origClose = db.close.bind(db);
            db.exec = (sql: string): void => {
              if (sql.trim().toUpperCase().startsWith('COMMIT')) {
                throw new Error('simulated commit failure');
              }
              origExec(sql);
            };
            db.close = (): void => {
              commitFailCloseCalls += 1;
              origClose();
            };
            return db;
          },
        },
      );

      await assert.rejects(
        () =>
          commitFailUoW({ items: true }, (repos) => {
            repos.items.insert('never-committed');
          }),
        /simulated commit failure/,
      );
      assert.equal(commitFailCloseCalls, 1);
      assert.equal((commitFailDb as DatabaseSync | null)?.isOpen, false);

      const itemsAfterCommitFail = await normalUoW({ repos: { items: true }, mode: 'read' }, (repos) =>
        repos.items.list(),
      );
      assert.deepEqual(itemsAfterCommitFail, [{ id: 1, name: 'ok' }]);

      // 4. ROLLBACK failure does not mask original callback error and still closes connection
      let rollbackFailCloseCalls = 0;
      let rollbackFailDb: DatabaseSync | null = null;
      const rollbackFailUoW = createUnitOfWork(
        dbPath,
        { items: createItemsRepo },
        {
          openDb: (path) => {
            const db = openDatabase(path);
            rollbackFailDb = db;
            const origExec = db.exec.bind(db);
            const origClose = db.close.bind(db);
            db.exec = (sql: string): void => {
              if (sql.trim().toUpperCase().startsWith('ROLLBACK')) {
                throw new Error('simulated rollback failure');
              }
              origExec(sql);
            };
            db.close = (): void => {
              rollbackFailCloseCalls += 1;
              origClose();
            };
            return db;
          },
        },
      );

      await assert.rejects(
        () =>
          rollbackFailUoW({ items: true }, () => {
            throw new Error('original callback error');
          }),
        /original callback error/,
      );
      assert.equal(rollbackFailCloseCalls, 1);
      assert.equal((rollbackFailDb as DatabaseSync | null)?.isOpen, false);

      // 5. Unknown runtime selection key throws inside try and closes connection
      closeCalls = 0;
      await assert.rejects(
        () => normalUoW({ bogus: true } as never, () => undefined),
        /Unknown repository "bogus"/,
      );
      assert.equal(closeCalls, 1);
      assert.equal((capturedDb as DatabaseSync | null)?.isOpen, false);

      // 6. Transaction already rolled back before error still preserves original error and closes connection
      closeCalls = 0;
      await assert.rejects(
        () =>
          normalUoW({ items: true }, () => {
            capturedDb?.exec('ROLLBACK;');
            throw new Error('post-rollback error');
          }),
        /post-rollback error/,
      );
      assert.equal(closeCalls, 1);
      assert.equal((capturedDb as DatabaseSync | null)?.isOpen, false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('sqlite helpers', () => {
  it('converts SQLite integer flags to and from boolean', () => {
    assert.equal(toBool(0), false);
    assert.equal(toBool(1), true);
    assert.equal(toBool(42), true);
    assert.equal(fromBool(false), 0);
    assert.equal(fromBool(true), 1);
  });

  it('parses JSON columns safely with fallback on empty or malformed input', () => {
    assert.deepEqual(parseJsonColumn<{ readonly theme: string }>('{"theme":"dark"}', { theme: 'light' }), {
      theme: 'dark',
    });
    assert.deepEqual(parseJsonColumn<readonly string[]>('["a","b"]', []), ['a', 'b']);
    assert.deepEqual(parseJsonColumn('', { theme: 'light' }), { theme: 'light' });
    assert.deepEqual(parseJsonColumn('   ', { theme: 'light' }), { theme: 'light' });
    assert.deepEqual(parseJsonColumn(null, { theme: 'light' }), { theme: 'light' });
    assert.deepEqual(parseJsonColumn(undefined, { theme: 'light' }), { theme: 'light' });
    assert.deepEqual(parseJsonColumn('{invalid-json', { theme: 'light' }), { theme: 'light' });
  });

  it('detects SQLite unique and foreign key constraint errors accurately', () => {
    const db = openDatabase(':memory:');
    try {
      db.exec(`
        CREATE TABLE parents (id INTEGER PRIMARY KEY);
        CREATE TABLE children (
          id INTEGER PRIMARY KEY,
          parent_id INTEGER NOT NULL REFERENCES parents(id),
          code TEXT NOT NULL UNIQUE,
          score INTEGER NOT NULL CHECK (score >= 0)
        );
      `);
      db.prepare('INSERT INTO parents (id) VALUES (?)').run(1);
      db.prepare('INSERT INTO children (id, parent_id, code, score) VALUES (?, ?, ?, ?)').run(
        1,
        1,
        'ABC',
        10,
      );

      let uniqueErr: unknown;
      try {
        db.prepare('INSERT INTO children (id, parent_id, code, score) VALUES (?, ?, ?, ?)').run(
          2,
          1,
          'ABC',
          10,
        );
      } catch (err) {
        uniqueErr = err;
      }
      assert.equal(isSqliteUniqueConstraintError(uniqueErr), true);
      assert.equal(isSqliteForeignKeyError(uniqueErr), false);

      let pkErr: unknown;
      try {
        db.prepare('INSERT INTO children (id, parent_id, code, score) VALUES (?, ?, ?, ?)').run(
          1,
          1,
          'XYZ',
          10,
        );
      } catch (err) {
        pkErr = err;
      }
      assert.equal(isSqliteUniqueConstraintError(pkErr), true);
      assert.equal(isSqliteForeignKeyError(pkErr), false);

      let fkErr: unknown;
      try {
        db.prepare('INSERT INTO children (id, parent_id, code, score) VALUES (?, ?, ?, ?)').run(
          3,
          999,
          'DEF',
          10,
        );
      } catch (err) {
        fkErr = err;
      }
      assert.equal(isSqliteForeignKeyError(fkErr), true);
      assert.equal(isSqliteUniqueConstraintError(fkErr), false);

      let checkErr: unknown;
      try {
        db.prepare('INSERT INTO children (id, parent_id, code, score) VALUES (?, ?, ?, ?)').run(
          4,
          1,
          'GHI',
          -1,
        );
      } catch (err) {
        checkErr = err;
      }
      assert.equal(isSqliteUniqueConstraintError(checkErr), false);
      assert.equal(isSqliteForeignKeyError(checkErr), false);
    } finally {
      db.close();
    }

    assert.equal(isSqliteUniqueConstraintError(null), false);
    assert.equal(isSqliteUniqueConstraintError(new Error('unrelated')), false);
    assert.equal(isSqliteForeignKeyError(undefined), false);
    assert.equal(isSqliteForeignKeyError(new Error('unrelated')), false);
  });

  it('validates positive integer route parameters with toPositiveInt', () => {
    assert.equal(toPositiveInt('1'), 1);
    assert.equal(toPositiveInt('42', 'course_id'), 42);
    assert.equal(toPositiveInt(String(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);

    const invalidInputs = ['', '0', '00', '-1', '1.5', 'abc', '12abc', '1e2', ' 5 ', '9007199254740992'];
    for (const raw of invalidInputs) {
      assert.throws(() => toPositiveInt(raw, 'lesson_id'), /Invalid lesson_id/);
    }
  });
});
