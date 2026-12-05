import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import { fromBool, toBool } from '../../infra/db/helpers.ts';
import type { UoWTransactionMode } from '../../infra/db/uow.ts';
import type {
  CourseCategorySummaryDto,
  CourseDetailsDto,
  CourseDto,
  CourseLessonVideoStatus,
  ListCoursesInput,
  PublicCourseLessonDto,
  PublicCourseModuleDto,
} from './dtos.ts';

export interface CreateCourseRecordInput {
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly thumbnailUrl: string | null;
  readonly categoryIds?: readonly number[];
  readonly nowIso: string;
}

export interface UpdateCourseRecordPatch {
  readonly name?: string;
  readonly slug?: string;
  readonly description?: string;
  readonly thumbnailUrl?: string | null;
  readonly categoryIds?: readonly number[];
}

export type CourseMutationResult =
  | { readonly ok: true; readonly course: CourseDto }
  | { readonly ok: false; readonly reason: 'course_not_found' }
  | {
      readonly ok: false;
      readonly reason: 'categories_not_found';
      readonly missingCategoryIds: readonly number[];
    };

export type PublishCourseLessonsRepoResult =
  | { readonly ok: true; readonly updatedCount: number }
  | { readonly ok: false; readonly reason: 'course_not_found' }
  | {
      readonly ok: false;
      readonly reason: 'video_not_ready';
      readonly blockingLessonIds: readonly number[];
    };

export interface FindCourseDetailsOptions {
  readonly includeUnpublished?: boolean;
}

export interface CoursesRepository {
  readonly hasAnyCourses: () => boolean;
  readonly listPublishedCourses: (filters?: ListCoursesInput) => readonly CourseDto[];
  readonly findById: (courseId: number) => CourseDto | null;
  readonly findBySlug: (slug: string) => CourseDto | null;
  readonly findPublishedCourseDetailsBySlug: (
    slug: string,
    options?: FindCourseDetailsOptions,
  ) => CourseDetailsDto | null;
  readonly createCourse: (input: CreateCourseRecordInput) => CourseMutationResult;
  readonly updateCourse: (
    courseId: number,
    patch: UpdateCourseRecordPatch,
    nowIso: string,
  ) => CourseMutationResult;
  readonly deleteCourse: (courseId: number) => boolean;
  readonly setCourseLessonsPublished: (
    courseId: number,
    published: boolean,
    nowIso: string,
  ) => PublishCourseLessonsRepoResult;
}

export interface CoursesUoWRepos {
  readonly courses: CoursesRepository;
}

export type CoursesUnitOfWork = <TResult>(
  selectionOrOptions:
    | { readonly courses: true }
    | {
        readonly repos: { readonly courses: true };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: CoursesUoWRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;

type SqliteRow = Readonly<Record<string, SQLOutputValue>>;

interface SqlClause {
  readonly clause: string;
  readonly params: readonly SQLInputValue[];
}

const VALID_VIDEO_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'processing',
  'ready',
  'failed',
]);

const toVideoStatus = (raw: SQLOutputValue): CourseLessonVideoStatus | null => {
  if (typeof raw !== 'string') {
    return null;
  }
  return VALID_VIDEO_STATUSES.has(raw) ? (raw as CourseLessonVideoStatus) : null;
};

const toCourseDto = (row: SqliteRow, categoryIds: readonly number[]): CourseDto =>
  Object.freeze({
    id: Number(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: String(row.description),
    thumbnailUrl: row.thumbnail_url === null ? null : String(row.thumbnail_url),
    categoryIds: Object.freeze([...categoryIds]),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

const toPublicLessonDto = (row: SqliteRow, prefix = ''): PublicCourseLessonDto => {
  const idKey = `${prefix}id`;
  const titleKey = `${prefix}title`;
  const slugKey = `${prefix}slug`;
  const descriptionKey = `${prefix}description`;
  const difficultyKey = `${prefix}difficulty`;
  const videoStatusKey = `${prefix}video_status`;
  const videoDurationKey = `${prefix}video_duration`;
  const readingDurationKey = `${prefix}reading_duration`;
  const isFreeKey = `${prefix}is_free`;
  const publishedKey = `${prefix}published`;
  const orderKey = `${prefix}order`;

  const rawVideoDuration = row[videoDurationKey];

  return Object.freeze({
    id: Number(row[idKey]),
    title: String(row[titleKey]),
    slug: String(row[slugKey]),
    description: String(row[descriptionKey]),
    difficulty: String(row[difficultyKey]),
    videoStatus: toVideoStatus(row[videoStatusKey] ?? null),
    videoDuration:
      rawVideoDuration === null || rawVideoDuration === undefined ? null : Number(rawVideoDuration),
    readingDuration: Number(row[readingDurationKey]),
    isFree: toBool(Number(row[isFreeKey])),
    published: toBool(Number(row[publishedKey])),
    order: Number(row[orderKey]),
  });
};

const deduplicateIds = (ids: readonly number[]): readonly number[] =>
  Object.freeze([...new Set(ids)]);

const escapeLikePattern = (term: string): string => term.replace(/[\\%_]/g, '\\$&');

const findMissingCategoryIds = (
  db: DatabaseSync,
  categoryIds: readonly number[],
): readonly number[] => {
  const uniqueIds = deduplicateIds(categoryIds);
  if (uniqueIds.length === 0) {
    return Object.freeze([]);
  }
  const placeholders = uniqueIds.map((): string => '?').join(', ');
  const existingRows = db
    .prepare(`SELECT id FROM categories WHERE id IN (${placeholders})`)
    .all(...uniqueIds);
  const existingSet = new Set(existingRows.map((row): number => Number(row.id)));
  return Object.freeze(uniqueIds.filter((id): boolean => !existingSet.has(id)));
};

const replaceCourseCategories = (
  db: DatabaseSync,
  courseId: number,
  categoryIds: readonly number[],
): void => {
  db.prepare('DELETE FROM categories_courses WHERE course_id = ?').run(courseId);
  const uniqueIds = deduplicateIds(categoryIds);
  if (uniqueIds.length === 0) {
    return;
  }
  const insertStmt = db.prepare(
    'INSERT INTO categories_courses (category_id, course_id) VALUES (?, ?)',
  );
  uniqueIds.forEach((categoryId: number): void => {
    insertStmt.run(categoryId, courseId);
  });
};

const fetchCategoryIdsForCourse = (db: DatabaseSync, courseId: number): readonly number[] => {
  const rows = db
    .prepare(
      'SELECT category_id FROM categories_courses WHERE course_id = ? ORDER BY category_id ASC',
    )
    .all(courseId);
  return Object.freeze(rows.map((row): number => Number(row.category_id)));
};

const fetchCategoryIdsByCourseIds = (
  db: DatabaseSync,
  courseIds: readonly number[],
): Readonly<Record<number, readonly number[]>> => {
  if (courseIds.length === 0) {
    return Object.freeze({});
  }
  const placeholders = courseIds.map((): string => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT course_id, category_id
       FROM categories_courses
       WHERE course_id IN (${placeholders})
       ORDER BY course_id ASC, category_id ASC`,
    )
    .all(...courseIds);

  const grouped = rows.reduce<Readonly<Record<number, readonly number[]>>>((acc, row) => {
    const courseId = Number(row.course_id);
    const categoryId = Number(row.category_id);
    const existing = acc[courseId] ?? [];
    return {
      ...acc,
      [courseId]: Object.freeze([...existing, categoryId]),
    };
  }, {});

  return Object.freeze(grouped);
};

const fetchCourseCategories = (
  db: DatabaseSync,
  courseId: number,
): readonly CourseCategorySummaryDto[] => {
  const rows = db
    .prepare(
      `SELECT cat.id, cat.name
       FROM categories_courses cc
       INNER JOIN categories cat ON cat.id = cc.category_id
       WHERE cc.course_id = ?
       ORDER BY cat.name ASC, cat.id ASC`,
    )
    .all(courseId);
  return Object.freeze(
    rows.map((row): CourseCategorySummaryDto =>
      Object.freeze({
        id: Number(row.id),
        name: String(row.name),
      }),
    ),
  );
};

const fetchPublishedModulesWithLessons = (
  db: DatabaseSync,
  courseId: number,
): readonly PublicCourseModuleDto[] => {
  const rows = db
    .prepare(
      `SELECT m.id AS module_id,
              m.title AS module_title,
              m."order" AS module_order,
              l.id AS lesson_id,
              l.title AS lesson_title,
              l.slug AS lesson_slug,
              l.description AS lesson_description,
              l.difficulty AS lesson_difficulty,
              l.video_status AS lesson_video_status,
              l.video_duration AS lesson_video_duration,
              l.reading_duration AS lesson_reading_duration,
              l.is_free AS lesson_is_free,
              l.published AS lesson_published,
              l."order" AS lesson_order
       FROM modules m
       INNER JOIN lessons l ON l.module_id = m.id
       WHERE m.course_id = ? AND l.published = 1
       ORDER BY m."order" ASC, m.id ASC, l."order" ASC, l.id ASC`,
    )
    .all(courseId);

  const grouped = rows.reduce<readonly PublicCourseModuleDto[]>((acc, row) => {
    const moduleId = Number(row.module_id);
    const lesson = toPublicLessonDto(row, 'lesson_');
    const last = acc[acc.length - 1];

    if (last?.id === moduleId) {
      const updatedLast: PublicCourseModuleDto = Object.freeze({
        ...last,
        lessons: Object.freeze([...last.lessons, lesson]),
      });
      return [...acc.slice(0, -1), updatedLast];
    }

    const nextModule: PublicCourseModuleDto = Object.freeze({
      id: moduleId,
      title: String(row.module_title),
      order: Number(row.module_order),
      lessons: Object.freeze([lesson]),
    });
    return [...acc, nextModule];
  }, []);

  return Object.freeze(grouped);
};

const fetchAllModulesWithLessons = (
  db: DatabaseSync,
  courseId: number,
): readonly PublicCourseModuleDto[] => {
  const moduleRows = db
    .prepare(
      `SELECT id, title, "order"
       FROM modules
       WHERE course_id = ?
       ORDER BY "order" ASC, id ASC`,
    )
    .all(courseId);

  if (moduleRows.length === 0) {
    return Object.freeze([]);
  }

  const lessonRows = db
    .prepare(
      `SELECT l.id, l.module_id, l.title, l.slug, l.description, l.difficulty,
              l.video_status, l.video_duration, l.reading_duration,
              l.is_free, l.published, l."order"
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.course_id = ?
       ORDER BY l."order" ASC, l.id ASC`,
    )
    .all(courseId);

  const lessonsByModule = lessonRows.reduce<
    Readonly<Record<number, readonly PublicCourseLessonDto[]>>
  >((acc, row) => {
    const moduleId = Number(row.module_id);
    const lesson = toPublicLessonDto(row);
    const existing = acc[moduleId] ?? [];
    return {
      ...acc,
      [moduleId]: Object.freeze([...existing, lesson]),
    };
  }, {});

  return Object.freeze(
    moduleRows.map((row): PublicCourseModuleDto => {
      const moduleId = Number(row.id);
      return Object.freeze({
        id: moduleId,
        title: String(row.title),
        order: Number(row.order),
        lessons: lessonsByModule[moduleId] ?? Object.freeze([]),
      });
    }),
  );
};

export const createCoursesRepository = (db: DatabaseSync): CoursesRepository => {
  const findById = (courseId: number): CourseDto | null => {
    const row = db
      .prepare(
        `SELECT id, name, slug, description, thumbnail_url, created_at, updated_at
         FROM courses
         WHERE id = ?`,
      )
      .get(courseId);
    if (row === undefined) {
      return null;
    }
    return toCourseDto(row, fetchCategoryIdsForCourse(db, courseId));
  };

  const findBySlug = (slug: string): CourseDto | null => {
    const row = db
      .prepare(
        `SELECT id, name, slug, description, thumbnail_url, created_at, updated_at
         FROM courses
         WHERE slug = ?`,
      )
      .get(slug);
    if (row === undefined) {
      return null;
    }
    const courseId = Number(row.id);
    return toCourseDto(row, fetchCategoryIdsForCourse(db, courseId));
  };

  return Object.freeze({
    hasAnyCourses: (): boolean => db.prepare('SELECT 1 FROM courses LIMIT 1').get() !== undefined,

    listPublishedCourses: (filters?: ListCoursesInput): readonly CourseDto[] => {
      const trimmedSearch = filters?.search?.trim();
      const searchClauses: readonly SqlClause[] =
        trimmedSearch !== undefined && trimmedSearch.length > 0
          ? [
              {
                clause:
                  "(LOWER(c.name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(c.description) LIKE LOWER(?) ESCAPE '\\')",
                params: [`%${escapeLikePattern(trimmedSearch)}%`, `%${escapeLikePattern(trimmedSearch)}%`],
              },
            ]
          : [];

      const categoryClauses: readonly SqlClause[] =
        filters?.categoryId !== undefined
          ? [
              {
                clause:
                  'EXISTS (SELECT 1 FROM categories_courses cc WHERE cc.course_id = c.id AND cc.category_id = ?)',
                params: [filters.categoryId],
              },
            ]
          : [];

      const publishedClauses: readonly SqlClause[] =
        filters?.includeUnpublished === true
          ? []
          : [
              {
                clause:
                  'EXISTS (SELECT 1 FROM modules m INNER JOIN lessons l ON l.module_id = m.id WHERE m.course_id = c.id AND l.published = 1)',
                params: [],
              },
            ];

      const clauses: readonly SqlClause[] = [
        ...publishedClauses,
        ...categoryClauses,
        ...searchClauses,
      ];

      const whereSql =
        clauses.length > 0 ? `WHERE ${clauses.map((item) => item.clause).join(' AND ')}` : '';
      const params = clauses.flatMap((item) => item.params);

      const rows = db
        .prepare(
          `SELECT c.id, c.name, c.slug, c.description, c.thumbnail_url, c.created_at, c.updated_at
           FROM courses c
           ${whereSql}
           ORDER BY c.id ASC`,
        )
        .all(...params);

      if (rows.length === 0) {
        return Object.freeze([]);
      }

      const courseIds = rows.map((row): number => Number(row.id));
      const categoryIdsMap = fetchCategoryIdsByCourseIds(db, courseIds);

      return Object.freeze(
        rows.map((row): CourseDto => {
          const courseId = Number(row.id);
          return toCourseDto(row, categoryIdsMap[courseId] ?? []);
        }),
      );
    },

    findById,

    findBySlug,

    findPublishedCourseDetailsBySlug: (
      slug: string,
      options?: FindCourseDetailsOptions,
    ): CourseDetailsDto | null => {
      const course = findBySlug(slug);
      if (course === null) {
        return null;
      }

      const includeUnpublished = options?.includeUnpublished === true;
      const modules = includeUnpublished
        ? fetchAllModulesWithLessons(db, course.id)
        : fetchPublishedModulesWithLessons(db, course.id);

      if (!includeUnpublished && modules.length === 0) {
        return null;
      }

      const categories = fetchCourseCategories(db, course.id);
      return Object.freeze({
        ...course,
        categories,
        modules,
      });
    },

    createCourse: (input: CreateCourseRecordInput): CourseMutationResult => {
      const categoryIds = input.categoryIds ?? [];
      const missingCategoryIds = findMissingCategoryIds(db, categoryIds);
      if (missingCategoryIds.length > 0) {
        return Object.freeze({
          ok: false,
          reason: 'categories_not_found',
          missingCategoryIds,
        });
      }

      const row = db
        .prepare(
          `INSERT INTO courses (name, slug, description, thumbnail_url, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           RETURNING id, name, slug, description, thumbnail_url, created_at, updated_at`,
        )
        .get(
          input.name,
          input.slug,
          input.description,
          input.thumbnailUrl,
          input.nowIso,
          input.nowIso,
        );

      if (row === undefined) {
        throw new Error('Failed to insert course record');
      }

      const courseId = Number(row.id);
      if (categoryIds.length > 0) {
        replaceCourseCategories(db, courseId, categoryIds);
      }

      const persistedCategoryIds = fetchCategoryIdsForCourse(db, courseId);
      return Object.freeze({
        ok: true,
        course: toCourseDto(row, persistedCategoryIds),
      });
    },

    updateCourse: (
      courseId: number,
      patch: UpdateCourseRecordPatch,
      nowIso: string,
    ): CourseMutationResult => {
      const existing = findById(courseId);
      if (existing === null) {
        return Object.freeze({ ok: false, reason: 'course_not_found' });
      }

      if (patch.categoryIds !== undefined) {
        const missingCategoryIds = findMissingCategoryIds(db, patch.categoryIds);
        if (missingCategoryIds.length > 0) {
          return Object.freeze({
            ok: false,
            reason: 'categories_not_found',
            missingCategoryIds,
          });
        }
      }

      const assignments: readonly (readonly [string, SQLInputValue])[] = [
        ...(patch.name !== undefined ? ([['name = ?', patch.name]] as const) : []),
        ...(patch.slug !== undefined ? ([['slug = ?', patch.slug]] as const) : []),
        ...(patch.description !== undefined
          ? ([['description = ?', patch.description]] as const)
          : []),
        ...(patch.thumbnailUrl !== undefined
          ? ([['thumbnail_url = ?', patch.thumbnailUrl]] as const)
          : []),
        ['updated_at = ?', nowIso] as const,
      ];

      const setClause = assignments.map(([clause]) => clause).join(', ');
      const values = assignments.map(([, value]) => value);

      const updatedRow = db
        .prepare(
          `UPDATE courses
           SET ${setClause}
           WHERE id = ?
           RETURNING id, name, slug, description, thumbnail_url, created_at, updated_at`,
        )
        .get(...values, courseId);

      if (updatedRow === undefined) {
        return Object.freeze({ ok: false, reason: 'course_not_found' });
      }

      if (patch.categoryIds !== undefined) {
        replaceCourseCategories(db, courseId, patch.categoryIds);
      }

      const persistedCategoryIds = fetchCategoryIdsForCourse(db, courseId);
      return Object.freeze({
        ok: true,
        course: toCourseDto(updatedRow, persistedCategoryIds),
      });
    },

    deleteCourse: (courseId: number): boolean => {
      const result = db.prepare('DELETE FROM courses WHERE id = ?').run(courseId);
      return Number(result.changes) > 0;
    },

    setCourseLessonsPublished: (
      courseId: number,
      published: boolean,
      nowIso: string,
    ): PublishCourseLessonsRepoResult => {
      const courseRow = db.prepare('SELECT 1 FROM courses WHERE id = ?').get(courseId);
      if (courseRow === undefined) {
        return Object.freeze({ ok: false, reason: 'course_not_found' });
      }

      if (published) {
        const blockingRows = db
          .prepare(
            `SELECT l.id
             FROM lessons l
             INNER JOIN modules m ON m.id = l.module_id
             WHERE m.course_id = ?
               AND l.video_status IN ('processing', 'failed')
             ORDER BY l.id ASC`,
          )
          .all(courseId);

        if (blockingRows.length > 0) {
          return Object.freeze({
            ok: false,
            reason: 'video_not_ready',
            blockingLessonIds: Object.freeze(blockingRows.map((row): number => Number(row.id))),
          });
        }
      }

      const result = db
        .prepare(
          `UPDATE lessons
           SET published = ?, updated_at = ?
           WHERE module_id IN (SELECT id FROM modules WHERE course_id = ?)`,
        )
        .run(fromBool(published), nowIso, courseId);

      return Object.freeze({
        ok: true,
        updatedCount: Number(result.changes),
      });
    },
  });
};
