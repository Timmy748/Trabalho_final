import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { badRequestError, notFoundError } from '../../shared/errors.js';
import type { ModuleDto } from './dtos.js';

export interface CreateModuleRecordInput {
  readonly courseId: number;
  readonly title: string;
  readonly order?: number;
  readonly nowIso: string;
}

export interface ModulesRepository {
  readonly courseExists: (courseId: number) => boolean;
  readonly listByCourseId: (courseId: number) => readonly ModuleDto[];
  readonly findById: (moduleId: number) => ModuleDto | null;
  readonly createModule: (input: CreateModuleRecordInput) => ModuleDto;
  readonly updateModule: (moduleId: number, title: string, nowIso: string) => ModuleDto | null;
  readonly reorderModules: (
    courseId: number,
    moduleIds: readonly number[],
    nowIso: string,
  ) => readonly ModuleDto[];
  readonly deleteModule: (moduleId: number) => boolean;
}

const mapRowToModuleDto = (row: Readonly<Record<string, SQLOutputValue>>): ModuleDto =>
  Object.freeze({
    id: Number(row.id),
    courseId: Number(row.course_id),
    title: String(row.title),
    order: Number(row.order),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

/**
 * Creates a functional repository for course `modules` bound to a single
 * SQLite `DatabaseSync` connection managed by Unit of Work.
 */
export const createModulesRepository = (db: DatabaseSync): ModulesRepository => {
  const courseExists = (courseId: number): boolean => {
    const row = db.prepare('SELECT 1 FROM courses WHERE id = ?').get(courseId);
    return row !== undefined;
  };

  const listByCourseId = (courseId: number): readonly ModuleDto[] => {
    const rows = db
      .prepare(
        `SELECT id, course_id, title, "order", created_at, updated_at
         FROM modules
         WHERE course_id = ?
         ORDER BY "order" ASC, id ASC`,
      )
      .all(courseId);
    return Object.freeze(rows.map((row) => mapRowToModuleDto(row)));
  };

  const findById = (moduleId: number): ModuleDto | null => {
    const row = db
      .prepare(
        `SELECT id, course_id, title, "order", created_at, updated_at
         FROM modules
         WHERE id = ?`,
      )
      .get(moduleId);
    return row === undefined ? null : mapRowToModuleDto(row);
  };

  return Object.freeze({
    courseExists,
    listByCourseId,
    findById,

    createModule: (input: CreateModuleRecordInput): ModuleDto => {
      const targetOrder =
        input.order ??
        ((): number => {
          const row = db
            .prepare('SELECT COALESCE(MAX("order"), 0) AS max_order FROM modules WHERE course_id = ?')
            .get(input.courseId);
          return Number(row?.max_order ?? 0) + 1;
        })();

      const row = db
        .prepare(
          `INSERT INTO modules (course_id, title, "order", created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           RETURNING id, course_id, title, "order", created_at, updated_at`,
        )
        .get(input.courseId, input.title, targetOrder, input.nowIso, input.nowIso);

      if (row === undefined) {
        throw new Error('Failed to insert module record');
      }

      return mapRowToModuleDto(row);
    },

    updateModule: (moduleId: number, title: string, nowIso: string): ModuleDto | null => {
      const row = db
        .prepare(
          `UPDATE modules
           SET title = ?, updated_at = ?
           WHERE id = ?
           RETURNING id, course_id, title, "order", created_at, updated_at`,
        )
        .get(title, nowIso, moduleId);

      return row === undefined ? null : mapRowToModuleDto(row);
    },

    reorderModules: (
      courseId: number,
      moduleIds: readonly number[],
      nowIso: string,
    ): readonly ModuleDto[] => {
      if (!courseExists(courseId)) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Course ${courseId} not found`);
      }

      const uniqueIds = new Set(moduleIds);
      if (uniqueIds.size !== moduleIds.length) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw badRequestError('Duplicate module IDs are not allowed');
      }

      const existingModules = listByCourseId(courseId);
      const existingIdSet = new Set(existingModules.map((moduleItem) => moduleItem.id));
      const invalidIds = moduleIds.filter((id) => !existingIdSet.has(id));

      if (invalidIds.length > 0) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw badRequestError(
          `Module IDs [${invalidIds.join(', ')}] do not belong to course ${courseId}`,
        );
      }

      if (moduleIds.length !== existingModules.length) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw badRequestError(
          `module_ids must include all modules of course ${courseId}`,
        );
      }

      const updateStmt = db.prepare(
        'UPDATE modules SET "order" = ?, updated_at = ? WHERE id = ? AND course_id = ?',
      );
      moduleIds.forEach((moduleId: number, index: number): void => {
        updateStmt.run(index + 1, nowIso, moduleId, courseId);
      });

      return listByCourseId(courseId);
    },

    deleteModule: (moduleId: number): boolean => {
      const result = db.prepare('DELETE FROM modules WHERE id = ?').run(moduleId);
      return Number(result.changes) > 0;
    },
  });
};
