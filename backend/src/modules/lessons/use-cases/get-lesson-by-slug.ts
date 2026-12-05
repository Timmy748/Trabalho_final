import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { GetLessonBySlugInputDto, LessonWithCourseDto } from '../dtos.ts';
import { resolveAccessibleLessonBySlug } from './lesson-access.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface GetLessonBySlugDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly now?: () => string;
}

export type GetLessonBySlugUseCase = (input: GetLessonBySlugInputDto) => Promise<LessonWithCourseDto>;

/**
 * Retrieves a single lesson by slug after validating publication visibility
 * and free/plan/admin access rules.
 */
export const createGetLessonBySlugUseCase =
  (deps: GetLessonBySlugDeps): GetLessonBySlugUseCase =>
  (input: GetLessonBySlugInputDto): Promise<LessonWithCourseDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW(
      { repos: { lessons: true }, mode: 'read' },
      (repos): LessonWithCourseDto =>
        resolveAccessibleLessonBySlug(repos.lessons, {
          slug: input.slug,
          auth: input.auth,
          nowIso,
        }),
    );
  };
