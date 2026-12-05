import { migrate } from '../src/infra/db/migrator.ts';

export const migration003CreatePlans = migrate({
  id: '003_create_plans',
  dependsOn: '002_create_refresh_tokens',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        value REAL NOT NULL CHECK (value >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS plans;');
  },
});
