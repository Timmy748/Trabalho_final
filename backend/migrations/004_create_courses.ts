import { migrate } from '../src/infra/db/migrator.js';

export const migration004CreateCourses = migrate({
  id: '004_create_courses',
  dependsOn: '003_create_plans',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE courses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL,
        thumbnail_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS courses;');
  },
});
