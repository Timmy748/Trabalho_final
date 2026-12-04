import { migrate } from '../src/infra/db/migrator.js';

export const migration005CreateUserPlans = migrate({
  id: '005_create_user_plans',
  dependsOn: '004_create_courses',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE user_plan (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        plan_id INTEGER NOT NULL REFERENCES plans (id) ON DELETE RESTRICT,
        payment_value REAL NOT NULL CHECK (payment_value >= 0),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE INDEX idx_user_plan_user_expires ON user_plan (user_id, expires_at);
      CREATE INDEX idx_user_plan_plan_id ON user_plan (plan_id);
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS user_plan;');
  },
});
