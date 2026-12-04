import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { CategoryDto } from './dtos.js';

export interface CategoriesRepository {
  readonly listCategories: () => readonly CategoryDto[];
  readonly findById: (id: number) => CategoryDto | null;
  readonly createCategory: (name: string, nowIso: string) => CategoryDto;
  readonly updateCategory: (id: number, name: string, nowIso: string) => CategoryDto | null;
  readonly deleteCategory: (id: number) => boolean;
  readonly findExistingIds: (ids: readonly number[]) => readonly number[];
  readonly replaceCourseCategories: (courseId: number, categoryIds: readonly number[]) => void;
}

const mapRowToCategoryDto = (row: Readonly<Record<string, SQLOutputValue>>): CategoryDto =>
  Object.freeze({
    id: Number(row.id),
    name: String(row.name),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

/**
 * Creates a functional repository for categories and `categories_courses` links
 * bound to a single SQLite `DatabaseSync` connection managed by Unit of Work.
 */
export const createCategoriesRepository = (db: DatabaseSync): CategoriesRepository => {
  const findById = (id: number): CategoryDto | null => {
    const row = db
      .prepare('SELECT id, name, created_at, updated_at FROM categories WHERE id = ?')
      .get(id);
    return row === undefined ? null : mapRowToCategoryDto(row);
  };

  return Object.freeze({
    listCategories: (): readonly CategoryDto[] => {
      const rows = db
        .prepare('SELECT id, name, created_at, updated_at FROM categories ORDER BY name ASC, id ASC')
        .all();
      return Object.freeze(rows.map((row) => mapRowToCategoryDto(row)));
    },

    findById,

    createCategory: (name: string, nowIso: string): CategoryDto => {
      const result = db
        .prepare('INSERT INTO categories (name, created_at, updated_at) VALUES (?, ?, ?)')
        .run(name, nowIso, nowIso);
      return Object.freeze({
        id: Number(result.lastInsertRowid),
        name,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    },

    updateCategory: (id: number, name: string, nowIso: string): CategoryDto | null => {
      const result = db
        .prepare('UPDATE categories SET name = ?, updated_at = ? WHERE id = ?')
        .run(name, nowIso, id);
      if (Number(result.changes) === 0) {
        return null;
      }
      return findById(id);
    },

    deleteCategory: (id: number): boolean => {
      const result = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
      return Number(result.changes) > 0;
    },

    findExistingIds: (ids: readonly number[]): readonly number[] => {
      const uniqueIds = Array.from(new Set(ids));
      if (uniqueIds.length === 0) {
        return Object.freeze([]);
      }
      const placeholders = uniqueIds.map((): string => '?').join(', ');
      const rows = db
        .prepare(`SELECT id FROM categories WHERE id IN (${placeholders}) ORDER BY id ASC`)
        .all(...uniqueIds);
      return Object.freeze(rows.map((row): number => Number(row.id)));
    },

    replaceCourseCategories: (courseId: number, categoryIds: readonly number[]): void => {
      db.prepare('DELETE FROM categories_courses WHERE course_id = ?').run(courseId);
      const uniqueIds = Array.from(new Set(categoryIds));
      if (uniqueIds.length === 0) {
        return;
      }
      const insertStmt = db.prepare(
        'INSERT INTO categories_courses (category_id, course_id) VALUES (?, ?)',
      );
      uniqueIds.forEach((categoryId: number): void => {
        insertStmt.run(categoryId, courseId);
      });
    },
  });
};
