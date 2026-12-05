import { notFoundError } from '../../../shared/errors.ts';
import type { CourseProgressDto, GetCourseProgressInputDto } from '../dtos.ts';
import type { ProgressUnitOfWork } from './types.ts';

export interface GetCourseProgressDeps {
  readonly withUoW: ProgressUnitOfWork;
}

export type GetCourseProgressUseCase = (
  input: GetCourseProgressInputDto,
) => Promise<CourseProgressDto>;

const calculateCompletionPercentage = (
  completedLessons: number,
  totalPublishedLessons: number,
): number =>
  totalPublishedLessons === 0
    ? 0
    : Math.round((completedLessons / totalPublishedLessons) * 10000) / 100;

/**
 * Retrieves a student's progress across all published lessons in a course,
 * returning 404 Not Found if the course does not exist.
 */
export const createGetCourseProgressUseCase =
  (deps: GetCourseProgressDeps): GetCourseProgressUseCase =>
  (input: GetCourseProgressInputDto): Promise<CourseProgressDto> =>
    deps.withUoW({ repos: { progress: true }, mode: 'read' }, (repos): CourseProgressDto => {
      if (!repos.progress.courseExists(input.courseId)) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Course ${input.courseId} not found`);
      }

      const lessons = repos.progress.getCourseProgress(input.userId, input.courseId);
      const totalPublishedLessons = lessons.length;
      const completedLessons = lessons.filter((lesson): boolean => lesson.completed).length;

      return Object.freeze({
        courseId: input.courseId,
        totalPublishedLessons,
        completedLessons,
        completionPercentage: calculateCompletionPercentage(
          completedLessons,
          totalPublishedLessons,
        ),
        lessons,
      });
    });
