import { migrate } from '../src/infra/db/migrator.ts';

export const migration007CreateCategories = migrate({
  id: '007_create_categories',
  dependsOn: '006_create_plan_courses',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS categories;');
  },
});
