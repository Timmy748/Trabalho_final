import { migrate } from '../src/infra/db/migrator.js';

export const migration010CreateLessons = migrate({
  id: '010_create_lessons',
  dependsOn: '009_create_modules',
  upgrade: (db) => {
    db.exec(`
      CREATE TABLE lessons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        module_id INTEGER NOT NULL REFERENCES modules (id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        video_status TEXT CHECK (
          video_status IS NULL
          OR video_status IN ('pending', 'processing', 'ready', 'failed')
        ),
        video_duration INTEGER CHECK (video_duration IS NULL OR video_duration >= 0),
        content_blocks TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(content_blocks)),
        reading_duration INTEGER NOT NULL DEFAULT 0 CHECK (reading_duration >= 0),
        is_free INTEGER NOT NULL DEFAULT 0 CHECK (is_free IN (0, 1)),
        published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
        "order" INTEGER NOT NULL CHECK ("order" >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX idx_lessons_module_order ON lessons (module_id, "order");
      CREATE INDEX idx_lessons_published ON lessons (published);
    `);
  },
  down: (db) => {
    db.exec('DROP TABLE IF EXISTS lessons;');
  },
});
