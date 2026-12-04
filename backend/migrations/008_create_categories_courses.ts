import { migrate } from '../src/infra/db/migrator.js';

export const migration008CreateCategoriesCourses = migrate({
  id: '008_create_categories_courses',
  dependsOn: '007_create_categories',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE categories_courses (
        category_id INTEGER NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
        course_id INTEGER NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
        PRIMARY KEY (category_id, course_id)
      );

      CREATE INDEX idx_categories_courses_course_id ON categories_courses (course_id);
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS categories_courses;');
  },
});
