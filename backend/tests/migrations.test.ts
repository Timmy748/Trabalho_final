import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { allMigrations } from '../migrations/index.js';
import { openDatabase } from '../src/infra/db/connection.js';
import {
  getAppliedMigrationIds,
  migrate,
  orderMigrations,
  rollbackAllMigrations,
  rollbackLastMigration,
  runMigrations,
  type Migration,
} from '../src/infra/db/migrator.js';

const EXPECTED_MVP_TABLES: readonly string[] = [
  'users',
  'refresh_token',
  'plans',
  'courses',
  'user_plan',
  'plan_courses',
  'categories',
  'categories_courses',
  'modules',
  'lessons',
  'user_lessons',
];

const listUserTables = (db: DatabaseSync): readonly string[] => {
  const rows = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name ASC`,
    )
    .all();
  return rows.map((row) => String(row.name));
};

const createNoopMigration = (id: string, dependsOn: string | null): Migration =>
  migrate({
    id,
    dependsOn,
    upgrade: () => undefined,
    down: () => undefined,
  });

describe('sqlite connection & migrations engine', () => {
  it('opens :memory: database with foreign_keys=ON and busy_timeout=5000', () => {
    const db = openDatabase(':memory:');
    try {
      const fk = db.prepare('PRAGMA foreign_keys;').get();
      const timeout = db.prepare('PRAGMA busy_timeout;').get();
      assert.equal(fk?.foreign_keys, 1);
      assert.equal(timeout?.timeout, 5000);
    } finally {
      db.close();
    }
  });

  it('creates missing parent directories and enables WAL mode for file-backed databases', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-db-test-'));
    const dbPath = join(tempDir, 'nested', 'dir', 'app.sqlite');
    const db = openDatabase(dbPath);
    try {
      const fk = db.prepare('PRAGMA foreign_keys;').get();
      const journal = db.prepare('PRAGMA journal_mode;').get();
      const timeout = db.prepare('PRAGMA busy_timeout;').get();
      assert.equal(fk?.foreign_keys, 1);
      assert.equal(journal?.journal_mode, 'wal');
      assert.equal(timeout?.timeout, 5000);
    } finally {
      db.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('orders migrations topologically regardless of input array order', () => {
    const m1 = createNoopMigration('001_first', null);
    const m2 = createNoopMigration('002_second', '001_first');
    const m3 = createNoopMigration('003_third', '002_second');

    const ordered = orderMigrations([m3, m1, m2]);
    assert.deepEqual(
      ordered.map((m) => m.id),
      ['001_first', '002_second', '003_third'],
    );
    assert.deepEqual(orderMigrations([]), []);
  });

  it('rejects invalid migration chains (duplicates, orphans, multiple roots, cycles)', () => {
    // Duplicate IDs
    assert.throws(
      () =>
        orderMigrations([
          createNoopMigration('001_dup', null),
          createNoopMigration('001_dup', '001_dup'),
        ]),
      /Duplicate migration id/,
    );

    // Empty ID
    assert.throws(() => orderMigrations([createNoopMigration('   ', null)]), /must not be empty/);

    // Missing dependency (orphan)
    assert.throws(
      () =>
        orderMigrations([
          createNoopMigration('001_root', null),
          createNoopMigration('002_orphan', '999_missing'),
        ]),
      /Missing dependency/,
    );

    // Multiple roots
    assert.throws(
      () =>
        orderMigrations([
          createNoopMigration('001_a', null),
          createNoopMigration('002_b', null),
        ]),
      /Multiple root migrations/,
    );

    // Self-dependency cycle
    assert.throws(
      () => orderMigrations([createNoopMigration('001_self', '001_self')]),
      /Cycle detected/,
    );

    // Cycle with no root
    assert.throws(
      () =>
        orderMigrations([
          createNoopMigration('001_a', '002_b'),
          createNoopMigration('002_b', '001_a'),
        ]),
      /Cycle or missing root migration/,
    );

    // Disconnected cycle alongside valid root
    assert.throws(
      () =>
        orderMigrations([
          createNoopMigration('001_root', null),
          createNoopMigration('002_a', '003_b'),
          createNoopMigration('003_b', '002_a'),
        ]),
      /Cycle detected/,
    );
  });

  it('applies all MVP migrations idempotently and records Sao Paulo timestamps', () => {
    const db = openDatabase(':memory:');
    try {
      const applied = runMigrations(db, allMigrations);
      assert.equal(applied.length, 11);
      assert.deepEqual(
        applied,
        allMigrations.map((m) => m.id),
      );

      // Idempotent re-run
      const secondRun = runMigrations(db, allMigrations);
      assert.deepEqual(secondRun, []);

      // Verify all tables + _migrations exist
      const tables = listUserTables(db);
      assert.deepEqual(tables, [...EXPECTED_MVP_TABLES, '_migrations'].toSorted());

      // Verify _migrations timestamps follow America/Sao_Paulo format
      const rows = db.prepare('SELECT id, applied_at FROM _migrations ORDER BY rowid ASC').all();
      assert.equal(rows.length, 11);
      for (const row of rows) {
        assert.match(
          String(row.applied_at),
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}-03:00$/,
        );
      }
    } finally {
      db.close();
    }
  });

  it('enforces foreign keys, JSON checks, boolean checks, and unique constraints', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, allMigrations);
      const now = '2026-12-04T20:00:00.000-03:00';

      // Invalid JSON in users.preferences fails CHECK
      assert.throws(() => {
        db.prepare(
          `INSERT INTO users (email, username, password_hash, preferences, role, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run('bad@example.com', 'badjson', 'hash', '{invalid-json', 'student', 1, now, now);
      }, /CHECK constraint failed/);

      // Invalid boolean in users.active fails CHECK
      assert.throws(() => {
        db.prepare(
          `INSERT INTO users (email, username, password_hash, preferences, role, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run('bad2@example.com', 'badbool', 'hash', '{}', 'student', 2, now, now);
      }, /CHECK constraint failed/);

      // Invalid role in users.role fails CHECK
      assert.throws(() => {
        db.prepare(
          `INSERT INTO users (email, username, password_hash, preferences, role, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run('bad3@example.com', 'badrole', 'hash', '{}', 'superadmin', 1, now, now);
      }, /CHECK constraint failed/);

      // Valid user insertion
      const userInsert = db
        .prepare(
          `INSERT INTO users (email, username, password_hash, preferences, role, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('alice@example.com', 'alice', 'phc$hash', '{"theme":"dark"}', 'student', 1, now, now);
      const userId = Number(userInsert.lastInsertRowid);

      // FK constraint on refresh_token prevents orphan user_id
      assert.throws(() => {
        db.prepare(
          `INSERT INTO refresh_token (token_hash, user_id, revoked, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).run('tok-orphan', 99999, 0, now, now);
      }, /FOREIGN KEY constraint failed/);

      // Valid refresh_token cascades when user is deleted
      db.prepare(
        `INSERT INTO refresh_token (token_hash, user_id, revoked, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('tok-valid', userId, 0, now, now);

      // Plan + user_plan ON DELETE RESTRICT check
      const planInsert = db
        .prepare('INSERT INTO plans (name, value, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run('Pro', 99.9, now, now);
      const planId = Number(planInsert.lastInsertRowid);

      db.prepare(
        `INSERT INTO user_plan (user_id, plan_id, payment_value, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(userId, planId, 99.9, now, '2027-12-04T20:00:00.000-03:00');

      assert.throws(() => {
        db.prepare('DELETE FROM plans WHERE id = ?').run(planId);
      }, /FOREIGN KEY constraint failed/);

      // Course -> Module -> Lesson -> UserLesson constraints
      const courseInsert = db
        .prepare(
          `INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('Node Mastery', 'node-mastery', 'Deep dive', null, now, now);
      const courseId = Number(courseInsert.lastInsertRowid);

      const moduleInsert = db
        .prepare(
          `INSERT INTO modules (course_id, title, "order", created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(courseId, 'Intro', 1, now, now);
      const moduleId = Number(moduleInsert.lastInsertRowid);

      // Invalid content_blocks JSON fails CHECK
      assert.throws(() => {
        db.prepare(
          `INSERT INTO lessons (module_id, title, slug, description, difficulty, video_status, content_blocks, reading_duration, is_free, published, "order", created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          moduleId,
          'Lesson 1',
          'lesson-1',
          'Desc',
          'beginner',
          null,
          'not-json',
          120,
          1,
          1,
          1,
          now,
          now,
        );
      }, /CHECK constraint failed/);

      // Invalid video_status fails CHECK
      assert.throws(() => {
        db.prepare(
          `INSERT INTO lessons (module_id, title, slug, description, difficulty, video_status, content_blocks, reading_duration, is_free, published, "order", created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          moduleId,
          'Lesson 1',
          'lesson-1',
          'Desc',
          'beginner',
          'transcoding',
          '[]',
          120,
          1,
          1,
          1,
          now,
          now,
        );
      }, /CHECK constraint failed/);

      const lessonInsert = db
        .prepare(
          `INSERT INTO lessons (module_id, title, slug, description, difficulty, video_status, video_duration, content_blocks, reading_duration, is_free, published, "order", created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          moduleId,
          'Lesson 1',
          'lesson-1',
          'Desc',
          'beginner',
          'ready',
          300,
          '[{"title":"Block 1","body":"Content"}]',
          60,
          1,
          1,
          1,
          now,
          now,
        );
      const lessonId = Number(lessonInsert.lastInsertRowid);

      // user_lessons unique (user_id, lesson_id)
      db.prepare(
        `INSERT INTO user_lessons (user_id, lesson_id, watched_seconds, completed, completed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(userId, lessonId, 45, 0, null, now);

      assert.throws(() => {
        db.prepare(
          `INSERT INTO user_lessons (user_id, lesson_id, watched_seconds, completed, completed_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(userId, lessonId, 60, 1, now, now);
      }, /UNIQUE constraint failed/);

      // Deleting user cascades refresh_token, user_plan, user_lessons
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM refresh_token').get()?.count, 0);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM user_plan').get()?.count, 0);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM user_lessons').get()?.count, 0);
    } finally {
      db.close();
    }
  });

  it('rolls back failed migration upgrades atomically', () => {
    const db = openDatabase(':memory:');
    try {
      const m1 = migrate({
        id: '001_ok',
        dependsOn: null,
        upgrade: (conn) => {
          conn.exec('CREATE TABLE ok_table (id INTEGER PRIMARY KEY);');
        },
        down: (conn) => {
          conn.exec('DROP TABLE IF EXISTS ok_table;');
        },
      });
      const m2 = migrate({
        id: '002_boom',
        dependsOn: '001_ok',
        upgrade: (conn) => {
          conn.exec('CREATE TABLE partial_table (id INTEGER PRIMARY KEY);');
          throw new Error('Simulated failure');
        },
        down: (conn) => {
          conn.exec('DROP TABLE IF EXISTS partial_table;');
        },
      });

      assert.throws(() => runMigrations(db, [m1, m2]), /Simulated failure/);
      assert.deepEqual(getAppliedMigrationIds(db), ['001_ok']);
      assert.deepEqual(listUserTables(db), ['_migrations', 'ok_table']);
    } finally {
      db.close();
    }
  });

  it('supports rollbackLastMigration and rollbackAllMigrations in reverse order', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, allMigrations);

      const rolledBackOne = rollbackLastMigration(db, allMigrations);
      assert.equal(rolledBackOne, '011_create_user_lessons');
      assert.equal(listUserTables(db).includes('user_lessons'), false);
      assert.equal(getAppliedMigrationIds(db).length, 10);

      const rolledBackRest = rollbackAllMigrations(db, allMigrations);
      assert.equal(rolledBackRest.length, 10);
      assert.equal(rolledBackRest[0], '010_create_lessons');
      assert.equal(rolledBackRest.at(-1), '001_create_users');
      assert.deepEqual(getAppliedMigrationIds(db), []);
      assert.deepEqual(listUserTables(db), ['_migrations']);

      // Rolling back when empty returns null
      assert.equal(rollbackLastMigration(db, allMigrations), null);

      // Can cleanly re-apply all migrations after full rollback
      const reapplied = runMigrations(db, allMigrations);
      assert.equal(reapplied.length, 11);
      assert.deepEqual(listUserTables(db), [...EXPECTED_MVP_TABLES, '_migrations'].toSorted());
    } finally {
      db.close();
    }
  });
});
