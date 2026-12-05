import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { toBool } from '../../infra/db/helpers.ts';
import type { CourseProgressLessonDto, UserLessonProgressDto } from './dtos.ts';

export interface LessonAccessInfo {
  readonly id: number;
  readonly published: boolean;
  readonly isFree: boolean;
  readonly courseId: number;
}

export interface ProgressRepository {
  readonly courseExists: (courseId: number) => boolean;
  readonly findCourseIdByReference: (courseRef: string | number) => number | null;
  readonly lessonExistsAndAccessible: (lessonId: number) => LessonAccessInfo | null;
  readonly hasActivePlanAccess: (userId: number, courseId: number, nowIso: string) => boolean;
  readonly getCourseProgress: (
    userId: number,
    courseId: number,
  ) => readonly CourseProgressLessonDto[];
  readonly upsertWatchedSeconds: (
    userId: number,
    lessonId: number,
    watchedSeconds: number,
    nowIso: string,
  ) => UserLessonProgressDto;
  readonly markCompleted: (
    userId: number,
    lessonId: number,
    nowIso: string,
  ) => UserLessonProgressDto;
  readonly unmarkCompleted: (
    userId: number,
    lessonId: number,
    nowIso: string,
  ) => UserLessonProgressDto;
}

const mapRowToUserLessonProgressDto = (
  row: Readonly<Record<string, SQLOutputValue>>,
): UserLessonProgressDto =>
  Object.freeze({
    id: Number(row.id),
    userId: Number(row.user_id),
    lessonId: Number(row.lesson_id),
    watchedSeconds: Number(row.watched_seconds),
    completed: toBool(Number(row.completed)),
    completedAt: row.completed_at === null ? null : String(row.completed_at),
    updatedAt: String(row.updated_at),
  });

const mapRowToCourseProgressLessonDto = (
  row: Readonly<Record<string, SQLOutputValue>>,
): CourseProgressLessonDto =>
  Object.freeze({
    lessonId: Number(row.lesson_id),
    title: String(row.title),
    slug: String(row.slug),
    moduleId: Number(row.module_id),
    watchedSeconds: Number(row.watched_seconds),
    completed: toBool(Number(row.completed)),
    completedAt: row.completed_at === null ? null : String(row.completed_at),
  });

const mapRowToLessonAccessInfo = (
  row: Readonly<Record<string, SQLOutputValue>>,
): LessonAccessInfo =>
  Object.freeze({
    id: Number(row.id),
    published: toBool(Number(row.published)),
    isFree: toBool(Number(row.is_free)),
    courseId: Number(row.course_id),
  });

export const createProgressRepository = (db: DatabaseSync): ProgressRepository =>
  Object.freeze({
    courseExists: (courseId: number): boolean => {
      const row = db.prepare('SELECT 1 FROM courses WHERE id = ?').get(courseId);
      return row !== undefined;
    },

    findCourseIdByReference: (courseRef: string | number): number | null => {
      if (typeof courseRef === 'number') {
        const row = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseRef);
        return row === undefined ? null : Number(row.id);
      }

      const trimmed = courseRef.trim();
      if (/^[1-9]\d*$/.test(trimmed)) {
        const row = db.prepare('SELECT id FROM courses WHERE id = ?').get(Number(trimmed));
        return row === undefined ? null : Number(row.id);
      }

      const row = db.prepare('SELECT id FROM courses WHERE slug = ?').get(trimmed);
      return row === undefined ? null : Number(row.id);
    },

    lessonExistsAndAccessible: (lessonId: number): LessonAccessInfo | null => {
      const row = db
        .prepare(
          `SELECT l.id, l.published, l.is_free, m.course_id
           FROM lessons l
           INNER JOIN modules m ON m.id = l.module_id
           WHERE l.id = ?`,
        )
        .get(lessonId);
      return row === undefined ? null : mapRowToLessonAccessInfo(row);
    },

    hasActivePlanAccess: (userId: number, courseId: number, nowIso: string): boolean => {
      const row = db
        .prepare(
          `SELECT 1
           FROM user_plan up
           INNER JOIN plan_courses pc ON pc.plan_id = up.plan_id
           WHERE up.user_id = ?
             AND pc.course_id = ?
             AND up.expires_at > ?
           LIMIT 1`,
        )
        .get(userId, courseId, nowIso);
      return row !== undefined;
    },

    getCourseProgress: (
      userId: number,
      courseId: number,
    ): readonly CourseProgressLessonDto[] => {
      const rows = db
        .prepare(
          `SELECT
             l.id AS lesson_id,
             l.title,
             l.slug,
             l.module_id,
             COALESCE(ul.watched_seconds, 0) AS watched_seconds,
             COALESCE(ul.completed, 0) AS completed,
             ul.completed_at
           FROM lessons l
           INNER JOIN modules m ON m.id = l.module_id
           LEFT JOIN user_lessons ul ON ul.lesson_id = l.id AND ul.user_id = ?
           WHERE m.course_id = ?
             AND l.published = 1
           ORDER BY m."order" ASC, l."order" ASC, m.id ASC, l.id ASC`,
        )
        .all(userId, courseId);
      return Object.freeze(rows.map(mapRowToCourseProgressLessonDto));
    },

    upsertWatchedSeconds: (
      userId: number,
      lessonId: number,
      watchedSeconds: number,
      nowIso: string,
    ): UserLessonProgressDto => {
      const row = db
        .prepare(
          `INSERT INTO user_lessons (user_id, lesson_id, watched_seconds, completed, completed_at, updated_at)
           VALUES (?, ?, ?, 0, NULL, ?)
           ON CONFLICT (user_id, lesson_id) DO UPDATE SET
             watched_seconds = excluded.watched_seconds,
             updated_at = excluded.updated_at
           RETURNING id, user_id, lesson_id, watched_seconds, completed, completed_at, updated_at`,
        )
        .get(userId, lessonId, watchedSeconds, nowIso);

      if (row === undefined) {
        throw new Error('Failed to upsert lesson watched seconds');
      }
      return mapRowToUserLessonProgressDto(row);
    },

    markCompleted: (
      userId: number,
      lessonId: number,
      nowIso: string,
    ): UserLessonProgressDto => {
      const row = db
        .prepare(
          `INSERT INTO user_lessons (user_id, lesson_id, watched_seconds, completed, completed_at, updated_at)
           VALUES (?, ?, 0, 1, ?, ?)
           ON CONFLICT (user_id, lesson_id) DO UPDATE SET
             completed = 1,
             completed_at = COALESCE(user_lessons.completed_at, excluded.completed_at),
             updated_at = excluded.updated_at
           RETURNING id, user_id, lesson_id, watched_seconds, completed, completed_at, updated_at`,
        )
        .get(userId, lessonId, nowIso, nowIso);

      if (row === undefined) {
        throw new Error('Failed to mark lesson as completed');
      }
      return mapRowToUserLessonProgressDto(row);
    },

    unmarkCompleted: (
      userId: number,
      lessonId: number,
      nowIso: string,
    ): UserLessonProgressDto => {
      const row = db
        .prepare(
          `INSERT INTO user_lessons (user_id, lesson_id, watched_seconds, completed, completed_at, updated_at)
           VALUES (?, ?, 0, 0, NULL, ?)
           ON CONFLICT (user_id, lesson_id) DO UPDATE SET
             completed = 0,
             completed_at = NULL,
             updated_at = excluded.updated_at
           RETURNING id, user_id, lesson_id, watched_seconds, completed, completed_at, updated_at`,
        )
        .get(userId, lessonId, nowIso);

      if (row === undefined) {
        throw new Error('Failed to unmark lesson completion');
      }
      return mapRowToUserLessonProgressDto(row);
    },
  });
