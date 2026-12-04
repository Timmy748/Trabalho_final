import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import {
  fromBool,
  isSqliteUniqueConstraintError,
  parseJsonColumn,
  toBool,
} from '../../infra/db/helpers.js';
import { badRequestError, conflictError, notFoundError } from '../../shared/errors.js';
import type {
  ContentBlockDto,
  CreateLessonInputDto,
  LessonDto,
  LessonWithCourseDto,
  UpdateLessonPatchDto,
  VideoStatus,
} from './dtos.js';

export interface LessonsRepository {
  readonly moduleExists: (moduleId: number) => boolean;
  readonly findById: (lessonId: number) => LessonDto | null;
  readonly findBySlugWithCourse: (slug: string) => LessonWithCourseDto | null;
  readonly findByIds: (lessonIds: readonly number[]) => readonly LessonDto[];
  readonly createLesson: (input: CreateLessonInputDto, nowIso: string) => LessonDto;
  readonly updateLesson: (
    lessonId: number,
    patch: UpdateLessonPatchDto,
    nowIso: string,
  ) => LessonDto | null;
  readonly bulkSetPublished: (
    lessonIds: readonly number[],
    published: boolean,
    nowIso: string,
  ) => readonly LessonDto[];
  readonly reorderAndMoveLessons: (
    targetModuleId: number,
    lessonIds: readonly number[],
    nowIso: string,
  ) => readonly LessonDto[];
  readonly deleteLesson: (lessonId: number) => boolean;
  readonly hasActivePlanAccessForCourse: (
    userId: number,
    courseId: number,
    nowIso: string,
  ) => boolean;
  readonly setVideoPending: (lessonId: number, nowIso: string) => LessonDto | null;
  readonly setVideoFailed: (lessonId: number, nowIso: string) => LessonDto | null;
  readonly clearLessonVideo: (lessonId: number, nowIso: string) => LessonDto | null;
}

const LESSON_COLUMNS = `
  id,
  module_id,
  title,
  slug,
  description,
  difficulty,
  video_status,
  video_duration,
  content_blocks,
  reading_duration,
  is_free,
  published,
  "order",
  created_at,
  updated_at
`;

const isBlockedVideoStatus = (videoStatus: VideoStatus): boolean =>
  videoStatus === 'processing' || videoStatus === 'failed';

const normalizeContentBlock = (block: ContentBlockDto): ContentBlockDto =>
  Object.freeze({
    title: block.title,
    body: block.body,
    ...(block.cite !== undefined ? { cite: block.cite } : {}),
    ...(block.image !== undefined ? { image: block.image } : {}),
  });

const normalizeContentBlocks = (
  blocks: readonly ContentBlockDto[],
): readonly ContentBlockDto[] => Object.freeze(blocks.map(normalizeContentBlock));

const parseStoredContentBlocks = (raw: SQLOutputValue | undefined): readonly ContentBlockDto[] => {
  const rawStr = typeof raw === 'string' ? raw : null;
  const parsed = parseJsonColumn<readonly ContentBlockDto[]>(rawStr, []);
  if (!Array.isArray(parsed)) {
    return Object.freeze([]);
  }
  return normalizeContentBlocks(parsed);
};

const toVideoStatus = (raw: SQLOutputValue | undefined): VideoStatus => {
  if (raw === null || raw === undefined) {
    return null;
  }
  const value = String(raw);
  if (
    value === 'pending' ||
    value === 'processing' ||
    value === 'ready' ||
    value === 'failed'
  ) {
    return value;
  }
  return null;
};

const mapRowToLessonDto = (row: Readonly<Record<string, SQLOutputValue>>): LessonDto =>
  Object.freeze({
    id: Number(row.id),
    moduleId: Number(row.module_id),
    title: String(row.title),
    slug: String(row.slug),
    description: String(row.description),
    difficulty: String(row.difficulty),
    videoStatus: toVideoStatus(row.video_status),
    videoDuration: row.video_duration === null ? null : Number(row.video_duration),
    contentBlocks: parseStoredContentBlocks(row.content_blocks),
    readingDuration: Number(row.reading_duration),
    isFree: toBool(Number(row.is_free)),
    published: toBool(Number(row.published)),
    order: Number(row.order),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

const mapRowToLessonWithCourseDto = (
  row: Readonly<Record<string, SQLOutputValue>>,
): LessonWithCourseDto =>
  Object.freeze({
    ...mapRowToLessonDto(row),
    courseId: Number(row.course_id),
  });

const deduplicateIds = (ids: readonly number[]): readonly number[] =>
  Object.freeze(Array.from(new Set(ids)));

/**
 * Creates a functional repository for `lessons` bound to a single SQLite `DatabaseSync`
 * connection managed by Unit of Work.
 */
export const createLessonsRepository = (db: DatabaseSync): LessonsRepository => {
  const moduleExists = (moduleId: number): boolean => {
    const row = db.prepare('SELECT 1 FROM modules WHERE id = ?').get(moduleId);
    return row !== undefined;
  };

  const findById = (lessonId: number): LessonDto | null => {
    const row = db
      .prepare(`SELECT ${LESSON_COLUMNS} FROM lessons WHERE id = ?`)
      .get(lessonId);
    return row === undefined ? null : mapRowToLessonDto(row);
  };

  const findByIds = (lessonIds: readonly number[]): readonly LessonDto[] => {
    const uniqueIds = deduplicateIds(lessonIds);
    if (uniqueIds.length === 0) {
      return Object.freeze([]);
    }
    const placeholders = uniqueIds.map((): string => '?').join(', ');
    const rows = db
      .prepare(`SELECT ${LESSON_COLUMNS} FROM lessons WHERE id IN (${placeholders}) ORDER BY id ASC`)
      .all(...uniqueIds);
    return Object.freeze(rows.map(mapRowToLessonDto));
  };

  const findBySlugWithCourse = (slug: string): LessonWithCourseDto | null => {
    const row = db
      .prepare(
        `SELECT
           l.id,
           l.module_id,
           m.course_id,
           l.title,
           l.slug,
           l.description,
           l.difficulty,
           l.video_status,
           l.video_duration,
           l.content_blocks,
           l.reading_duration,
           l.is_free,
           l.published,
           l."order",
           l.created_at,
           l.updated_at
         FROM lessons l
         INNER JOIN modules m ON m.id = l.module_id
         WHERE l.slug = ?`,
      )
      .get(slug);
    return row === undefined ? null : mapRowToLessonWithCourseDto(row);
  };

  const createLesson = (input: CreateLessonInputDto, nowIso: string): LessonDto => {
    if (!moduleExists(input.moduleId)) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Module ${input.moduleId} not found`);
    }

    const order =
      input.order ??
      ((): number => {
        const nextRow = db
          .prepare('SELECT COALESCE(MAX("order"), 0) + 1 AS next_order FROM lessons WHERE module_id = ?')
          .get(input.moduleId);
        return nextRow === undefined ? 1 : Number(nextRow.next_order);
      })();

    const serializedBlocks = JSON.stringify(normalizeContentBlocks(input.contentBlocks));

    try {
      const row = db
        .prepare(
          `INSERT INTO lessons (
             module_id,
             title,
             slug,
             description,
             difficulty,
             video_status,
             video_duration,
             content_blocks,
             reading_duration,
             is_free,
             published,
             "order",
             created_at,
             updated_at
           )
           VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)
           RETURNING ${LESSON_COLUMNS}`,
        )
        .get(
          input.moduleId,
          input.title,
          input.slug,
          input.description,
          input.difficulty,
          serializedBlocks,
          input.readingDuration,
          fromBool(input.isFree),
          fromBool(input.published),
          order,
          nowIso,
          nowIso,
        );

      if (row === undefined) {
        throw new Error('Failed to insert lesson record');
      }
      return mapRowToLessonDto(row);
    } catch (error: unknown) {
      if (isSqliteUniqueConstraintError(error)) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw conflictError(`Lesson with slug "${input.slug}" already exists`);
      }
      throw error;
    }
  };

  const updateLesson = (
    lessonId: number,
    patch: UpdateLessonPatchDto,
    nowIso: string,
  ): LessonDto | null => {
    const existing = findById(lessonId);
    if (existing === null) {
      return null;
    }

    if (patch.published === true && isBlockedVideoStatus(existing.videoStatus)) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw conflictError(
        `Cannot publish lesson ${lessonId} while video_status is "${existing.videoStatus}"`,
      );
    }

    if (patch.moduleId !== undefined && !moduleExists(patch.moduleId)) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Module ${patch.moduleId} not found`);
    }

    const assignments: readonly (readonly [string, SQLInputValue])[] = [
      ...(patch.moduleId !== undefined ? ([['module_id = ?', patch.moduleId]] as const) : []),
      ...(patch.title !== undefined ? ([['title = ?', patch.title]] as const) : []),
      ...(patch.slug !== undefined ? ([['slug = ?', patch.slug]] as const) : []),
      ...(patch.description !== undefined
        ? ([['description = ?', patch.description]] as const)
        : []),
      ...(patch.difficulty !== undefined ? ([['difficulty = ?', patch.difficulty]] as const) : []),
      ...(patch.contentBlocks !== undefined
        ? ([['content_blocks = ?', JSON.stringify(normalizeContentBlocks(patch.contentBlocks))]] as const)
        : []),
      ...(patch.readingDuration !== undefined
        ? ([['reading_duration = ?', patch.readingDuration]] as const)
        : []),
      ...(patch.isFree !== undefined ? ([['is_free = ?', fromBool(patch.isFree)]] as const) : []),
      ...(patch.published !== undefined
        ? ([['published = ?', fromBool(patch.published)]] as const)
        : []),
      ['updated_at = ?', nowIso] as const,
    ];

    const setClause = assignments.map(([clause]): string => clause).join(', ');
    const values = assignments.map(([, val]): SQLInputValue => val);

    try {
      const row = db
        .prepare(
          `UPDATE lessons
           SET ${setClause}
           WHERE id = ?
           RETURNING ${LESSON_COLUMNS}`,
        )
        .get(...values, lessonId);

      return row === undefined ? null : mapRowToLessonDto(row);
    } catch (error: unknown) {
      if (isSqliteUniqueConstraintError(error) && patch.slug !== undefined) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw conflictError(`Lesson with slug "${patch.slug}" already exists`);
      }
      throw error;
    }
  };

  const bulkSetPublished = (
    lessonIds: readonly number[],
    published: boolean,
    nowIso: string,
  ): readonly LessonDto[] => {
    const uniqueIds = deduplicateIds(lessonIds);
    if (uniqueIds.length === 0) {
      return Object.freeze([]);
    }

    const existingLessons = findByIds(uniqueIds);
    const existingSet = new Set(existingLessons.map((lesson): number => lesson.id));
    const missingIds = uniqueIds.filter((id): boolean => !existingSet.has(id));

    if (missingIds.length > 0) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Lesson(s) not found: ${missingIds.join(', ')}`);
    }

    if (published) {
      const ineligibleIds = existingLessons
        .filter((lesson): boolean => isBlockedVideoStatus(lesson.videoStatus))
        .map((lesson): number => lesson.id);

      if (ineligibleIds.length > 0) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw conflictError(
          `Cannot publish lessons with processing or failed video: ${ineligibleIds.join(', ')}`,
        );
      }
    }

    const placeholders = uniqueIds.map((): string => '?').join(', ');
    db.prepare(
      `UPDATE lessons
       SET published = ?, updated_at = ?
       WHERE id IN (${placeholders})`,
    ).run(fromBool(published), nowIso, ...uniqueIds);

    return findByIds(uniqueIds);
  };

  const reorderAndMoveLessons = (
    targetModuleId: number,
    lessonIds: readonly number[],
    nowIso: string,
  ): readonly LessonDto[] => {
    if (!moduleExists(targetModuleId)) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Module ${targetModuleId} not found`);
    }

    const uniqueIds = deduplicateIds(lessonIds);
    if (uniqueIds.length !== lessonIds.length) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw badRequestError('lesson_ids must not contain duplicate IDs');
    }

    const existingLessons = findByIds(uniqueIds);
    const existingSet = new Set(existingLessons.map((lesson): number => lesson.id));
    const missingIds = uniqueIds.filter((id): boolean => !existingSet.has(id));

    if (missingIds.length > 0) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Lesson(s) not found: ${missingIds.join(', ')}`);
    }

    const updateStmt = db.prepare(
      'UPDATE lessons SET module_id = ?, "order" = ?, updated_at = ? WHERE id = ?',
    );
    uniqueIds.forEach((lessonId: number, index: number): void => {
      updateStmt.run(targetModuleId, index + 1, nowIso, lessonId);
    });

    const rows = db
      .prepare(
        `SELECT ${LESSON_COLUMNS}
         FROM lessons
         WHERE module_id = ?
         ORDER BY "order" ASC, id ASC`,
      )
      .all(targetModuleId);
    return Object.freeze(rows.map(mapRowToLessonDto));
  };

  const deleteLesson = (lessonId: number): boolean => {
    const result = db.prepare('DELETE FROM lessons WHERE id = ?').run(lessonId);
    return Number(result.changes) > 0;
  };

  const hasActivePlanAccessForCourse = (
    userId: number,
    courseId: number,
    nowIso: string,
  ): boolean => {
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
  };

  const setVideoPending = (lessonId: number, nowIso: string): LessonDto | null => {
    const row = db
      .prepare(
        `UPDATE lessons
         SET video_status = 'pending', video_duration = NULL, updated_at = ?
         WHERE id = ?
         RETURNING ${LESSON_COLUMNS}`,
      )
      .get(nowIso, lessonId);
    return row === undefined ? null : mapRowToLessonDto(row);
  };

  const setVideoFailed = (lessonId: number, nowIso: string): LessonDto | null => {
    const row = db
      .prepare(
        `UPDATE lessons
         SET video_status = 'failed', updated_at = ?
         WHERE id = ?
         RETURNING ${LESSON_COLUMNS}`,
      )
      .get(nowIso, lessonId);
    return row === undefined ? null : mapRowToLessonDto(row);
  };

  const clearLessonVideo = (lessonId: number, nowIso: string): LessonDto | null => {
    const row = db
      .prepare(
        `UPDATE lessons
         SET video_status = NULL, video_duration = NULL, updated_at = ?
         WHERE id = ?
         RETURNING ${LESSON_COLUMNS}`,
      )
      .get(nowIso, lessonId);
    return row === undefined ? null : mapRowToLessonDto(row);
  };

  return Object.freeze({
    moduleExists,
    findById,
    findBySlugWithCourse,
    findByIds,
    createLesson,
    updateLesson,
    bulkSetPublished,
    reorderAndMoveLessons,
    deleteLesson,
    hasActivePlanAccessForCourse,
    setVideoPending,
    setVideoFailed,
    clearLessonVideo,
  });
};
