import { migrate } from '../src/infra/db/migrator.ts';

export const migration001CreateUsers = migrate({
  id: '001_create_users',
  dependsOn: null,
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        profile_picture TEXT,
        preferences TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(preferences)),
        role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX idx_users_role_active ON users (role, active);
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS users;');
  },
});
