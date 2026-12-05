import { notFoundError } from '../../../shared/errors.ts';
import type { CoursesUnitOfWork } from '../repository.ts';

export interface DeleteCourseDeps {
  readonly withUoW: CoursesUnitOfWork;
}

export type DeleteCourseUseCase = (courseId: number) => Promise<void>;

/**
 * Deletes an existing course, failing with 404 Not Found if it does not exist.
 */
export const createDeleteCourseUseCase =
  (deps: DeleteCourseDeps): DeleteCourseUseCase =>
  async (courseId: number): Promise<void> => {
    const deleted = await deps.withUoW(
      { repos: { courses: true }, mode: 'immediate' },
      (repos) => repos.courses.deleteCourse(courseId),
    );

    if (!deleted) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Course ${courseId} not found`);
    }
  };
