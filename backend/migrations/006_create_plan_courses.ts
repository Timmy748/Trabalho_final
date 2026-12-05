import { migrate } from '../src/infra/db/migrator.ts';

export const migration006CreatePlanCourses = migrate({
  id: '006_create_plan_courses',
  dependsOn: '005_create_user_plans',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE plan_courses (
        plan_id INTEGER NOT NULL REFERENCES plans (id) ON DELETE CASCADE,
        course_id INTEGER NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
        PRIMARY KEY (plan_id, course_id)
      );

      CREATE INDEX idx_plan_courses_course_id ON plan_courses (course_id);
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS plan_courses;');
  },
});
