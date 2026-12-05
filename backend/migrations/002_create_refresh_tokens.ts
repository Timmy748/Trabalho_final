import { migrate } from '../src/infra/db/migrator.ts';

export const migration002CreateRefreshTokens = migrate({
  id: '002_create_refresh_tokens',
  dependsOn: '001_create_users',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE refresh_token (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX idx_refresh_token_user_id ON refresh_token (user_id);
      CREATE INDEX idx_refresh_token_expires_at ON refresh_token (expires_at);
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS refresh_token;');
  },
});
