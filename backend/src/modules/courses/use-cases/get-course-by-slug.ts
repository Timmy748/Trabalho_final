import { notFoundError } from '../../../shared/errors.ts';
import type { CourseDetailsDto, GetCourseBySlugInput } from '../dtos.ts';
import type { CoursesUnitOfWork } from '../repository.ts';

export interface GetCourseBySlugDeps {
  readonly withUoW: CoursesUnitOfWork;
}

export type GetCourseBySlugUseCase = (input: GetCourseBySlugInput) => Promise<CourseDetailsDto>;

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
        throw notFoundError(`Course "${input.slug}" not found`);
      }
      return course;
    });
