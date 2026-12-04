import { migrate } from '../src/infra/db/migrator.js';

export const migration011CreateUserLessons = migrate({
  id: '011_create_user_lessons',
  dependsOn: '010_create_lessons',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE user_lessons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        lesson_id INTEGER NOT NULL REFERENCES lessons (id) ON DELETE CASCADE,
        watched_seconds INTEGER NOT NULL DEFAULT 0 CHECK (watched_seconds >= 0),
        completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
        completed_at TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE (user_id, lesson_id)
      );

      CREATE INDEX idx_user_lessons_user_completed ON user_lessons (user_id, completed);
      CREATE INDEX idx_user_lessons_lesson_id ON user_lessons (lesson_id);
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS user_lessons;');
  },
});
