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

export const createGetCourseProgressUseCase =
  (deps: GetCourseProgressDeps): GetCourseProgressUseCase =>
  (input: GetCourseProgressInputDto): Promise<CourseProgressDto> =>
    deps.withUoW({ repos: { progress: true }, mode: 'read' }, (repos): CourseProgressDto => {
      const courseId = repos.progress.findCourseIdByReference(input.courseRef);
      if (courseId === null) {
        throw notFoundError(`Course ${input.courseRef} not found`);
      }

      const lessons = repos.progress.getCourseProgress(input.userId, courseId);
      const totalPublishedLessons = lessons.length;
      const completedLessons = lessons.filter((lesson): boolean => lesson.completed).length;

      return Object.freeze({
        courseId,
        totalPublishedLessons,
        completedLessons,
        completionPercentage: calculateCompletionPercentage(
          completedLessons,
          totalPublishedLessons,
        ),
        lessons,
      });
    });
