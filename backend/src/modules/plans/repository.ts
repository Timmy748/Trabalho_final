import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { isSqliteForeignKeyError } from '../../infra/db/helpers.ts';
import type { UoWTransactionMode } from '../../infra/db/uow.ts';
import type { PlanCourseSummaryDto, PlanDto, UpdatePlanInput } from './dtos.ts';

export interface CreatePlanRecordInput {
  readonly name: string;
  readonly value: number;
  readonly nowIso: string;
}

export type DeletePlanResult = 'deleted' | 'not_found' | 'in_use';

export type LinkCoursesResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'plan_not_found' }
  | {
      readonly ok: false;
      readonly reason: 'courses_not_found';
      readonly missingCourseIds: readonly number[];
    };

export type UnlinkCourseResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'plan_not_found' | 'link_not_found' };

export interface PlansRepository {
  readonly listPlans: () => readonly PlanDto[];
  readonly findById: (planId: number) => PlanDto | null;
  readonly findPlanCourses: (planId: number) => readonly PlanCourseSummaryDto[];
  readonly createPlan: (input: CreatePlanRecordInput) => PlanDto;
  readonly updatePlan: (planId: number, patch: UpdatePlanInput, nowIso: string) => PlanDto | null;
  readonly deletePlan: (planId: number) => DeletePlanResult;
  readonly linkCourses: (planId: number, courseIds: readonly number[]) => LinkCoursesResult;
  readonly unlinkCourse: (planId: number, courseId: number) => UnlinkCourseResult;
}

export interface PlansUoWRepos {
  readonly plans: PlansRepository;
}

export type PlansUoW = <TResult>(
  selectionOrOptions:
    | { readonly plans: true }
    | { readonly repos: { readonly plans: true }; readonly mode?: UoWTransactionMode },
  callback: (repos: PlansUoWRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;

const toPlanDto = (row: Readonly<Record<string, SQLOutputValue>>): PlanDto =>
  Object.freeze({
    id: Number(row.id),
    name: String(row.name),
    value: Number(row.value),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

const toPlanCourseSummaryDto = (
  row: Readonly<Record<string, SQLOutputValue>>,
): PlanCourseSummaryDto =>
  Object.freeze({
    id: Number(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: String(row.description),
    thumbnailUrl: row.thumbnail_url === null ? null : String(row.thumbnail_url),
  });

const deduplicatePositiveIds = (ids: readonly number[]): readonly number[] =>
  Object.freeze([...new Set(ids)]);

/**
 * Creates a pure functional repository for `plans` and `plan_courses` bound to a SQLite connection.
 */
export const createPlansRepository = (db: DatabaseSync): PlansRepository =>
  Object.freeze({
    listPlans: (): readonly PlanDto[] => {
      const rows = db
        .prepare('SELECT id, name, value, created_at, updated_at FROM plans ORDER BY id ASC')
        .all();
      return Object.freeze(rows.map(toPlanDto));
    },

    findById: (planId: number): PlanDto | null => {
      const row = db
        .prepare('SELECT id, name, value, created_at, updated_at FROM plans WHERE id = ?')
        .get(planId);
      return row === undefined ? null : toPlanDto(row);
    },

    findPlanCourses: (planId: number): readonly PlanCourseSummaryDto[] => {
      const rows = db
        .prepare(
          `SELECT c.id, c.name, c.slug, c.description, c.thumbnail_url
           FROM plan_courses pc
           INNER JOIN courses c ON c.id = pc.course_id
           WHERE pc.plan_id = ?
           ORDER BY c.id ASC`,
        )
        .all(planId);
      return Object.freeze(rows.map(toPlanCourseSummaryDto));
    },

    createPlan: (input: CreatePlanRecordInput): PlanDto => {
      const row = db
        .prepare(
          `INSERT INTO plans (name, value, created_at, updated_at)
           VALUES (?, ?, ?, ?)
           RETURNING id, name, value, created_at, updated_at`,
        )
        .get(input.name, input.value, input.nowIso, input.nowIso);

      if (row === undefined) {
        throw new Error('Failed to insert plan record');
      }
      return toPlanDto(row);
    },

    updatePlan: (planId: number, patch: UpdatePlanInput, nowIso: string): PlanDto | null => {
      const assignments: readonly (readonly [string, string | number])[] = [
        ...(patch.name !== undefined ? ([['name = ?', patch.name]] as const) : []),
        ...(patch.value !== undefined ? ([['value = ?', patch.value]] as const) : []),
        ['updated_at = ?', nowIso] as const,
      ];

      const setClause = assignments.map(([clause]) => clause).join(', ');
      const values = assignments.map(([, val]) => val);

      const row = db
        .prepare(
          `UPDATE plans
           SET ${setClause}
           WHERE id = ?
           RETURNING id, name, value, created_at, updated_at`,
        )
        .get(...values, planId);

      return row === undefined ? null : toPlanDto(row);
    },

    deletePlan: (planId: number): DeletePlanResult => {
      try {
        const result = db.prepare('DELETE FROM plans WHERE id = ?').run(planId);
        return Number(result.changes) > 0 ? 'deleted' : 'not_found';
      } catch (error: unknown) {
        if (isSqliteForeignKeyError(error)) {
          return 'in_use';
        }
        throw error;
      }
    },

    linkCourses: (planId: number, courseIds: readonly number[]): LinkCoursesResult => {
      const planRow = db.prepare('SELECT 1 FROM plans WHERE id = ?').get(planId);
      if (planRow === undefined) {
        return Object.freeze({ ok: false, reason: 'plan_not_found' });
      }

      const uniqueCourseIds = deduplicatePositiveIds(courseIds);
      if (uniqueCourseIds.length > 0) {
        const placeholders = uniqueCourseIds.map(() => '?').join(', ');
        const existingRows = db
          .prepare(`SELECT id FROM courses WHERE id IN (${placeholders})`)
          .all(...uniqueCourseIds);
        const existingSet = new Set(existingRows.map((row) => Number(row.id)));
        const missingCourseIds = uniqueCourseIds.filter((courseId) => !existingSet.has(courseId));

        if (missingCourseIds.length > 0) {
          return Object.freeze({
            ok: false,
            reason: 'courses_not_found',
            missingCourseIds: Object.freeze(missingCourseIds),
          });
        }
      }

      const insertStmt = db.prepare(
        'INSERT OR IGNORE INTO plan_courses (plan_id, course_id) VALUES (?, ?)',
      );
      uniqueCourseIds.forEach((courseId) => {
        insertStmt.run(planId, courseId);
      });

      return Object.freeze({ ok: true });
    },

    unlinkCourse: (planId: number, courseId: number): UnlinkCourseResult => {
      const planRow = db.prepare('SELECT 1 FROM plans WHERE id = ?').get(planId);
      if (planRow === undefined) {
        return Object.freeze({ ok: false, reason: 'plan_not_found' });
      }

      const result = db
        .prepare('DELETE FROM plan_courses WHERE plan_id = ? AND course_id = ?')
        .run(planId, courseId);

      if (Number(result.changes) === 0) {
        return Object.freeze({ ok: false, reason: 'link_not_found' });
      }

      return Object.freeze({ ok: true });
    },
  });
