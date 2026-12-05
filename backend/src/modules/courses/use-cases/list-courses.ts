import type { CourseDto, ListCoursesInput } from '../dtos.ts';
import type { CoursesUnitOfWork } from '../repository.ts';

export interface ListCoursesDeps {
  readonly withUoW: CoursesUnitOfWork;
}

export type ListCoursesUseCase = (input?: ListCoursesInput) => Promise<readonly CourseDto[]>;

/**
 * Lists published courses (courses that have at least one published lesson),
 * optionally filtered by category ID and/or search term.
 */
export const createListCoursesUseCase =
  (deps: ListCoursesDeps): ListCoursesUseCase =>
  (input?: ListCoursesInput): Promise<readonly CourseDto[]> =>
    deps.withUoW({ repos: { courses: true }, mode: 'read' }, (repos) =>
      repos.courses.listPublishedCourses(input),
    );
