import { migrate } from '../src/infra/db/migrator.ts';

export const migration009CreateModules = migrate({
  id: '009_create_modules',
  dependsOn: '008_create_categories_courses',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE modules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_id INTEGER NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        "order" INTEGER NOT NULL CHECK ("order" >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX idx_modules_course_order ON modules (course_id, "order");
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS modules;');
  },
});
