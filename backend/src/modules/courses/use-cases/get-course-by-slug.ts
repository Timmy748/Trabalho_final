import { notFoundError } from '../../../shared/errors.js';
import type { CourseDetailsDto, GetCourseBySlugInput } from '../dtos.js';
import type { CoursesUnitOfWork } from '../repository.js';

export interface GetCourseBySlugDeps {
  readonly withUoW: CoursesUnitOfWork;
}

export type GetCourseBySlugUseCase = (input: GetCourseBySlugInput) => Promise<CourseDetailsDto>;

/**
 * Retrieves course details with its ordered modules and lessons by slug.
 * For non-admin callers, courses without any published lessons fail with 404 Not Found.
 */
export const createGetCourseBySlugUseCase =
  (deps: GetCourseBySlugDeps): GetCourseBySlugUseCase =>
  (input: GetCourseBySlugInput): Promise<CourseDetailsDto> =>
    deps.withUoW({ repos: { courses: true }, mode: 'read' }, (repos) => {
      const course = repos.courses.findPublishedCourseDetailsBySlug(
        input.slug,
        input.includeUnpublished !== undefined
          ? { includeUnpublished: input.includeUnpublished }
          : undefined,
      );
      if (course === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Course "${input.slug}" not found`);
      }
      return course;
    });
