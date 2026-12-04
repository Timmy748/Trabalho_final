import { notFoundError } from '../../../shared/errors.js';
import type { LessonVideoStatusDto } from '../dtos.js';
import type { LessonsUnitOfWork } from './types.js';

export interface GetLessonVideoStatusDeps {
  readonly withUoW: LessonsUnitOfWork;
}

export type GetLessonVideoStatusUseCase = (lessonId: number) => Promise<LessonVideoStatusDto>;

/**
 * Returns the current HLS transcoding status (`videoStatus`) and `videoDuration`
 * for the given lesson, or throws 404 if the lesson does not exist.
 */
export const createGetLessonVideoStatusUseCase =
  (deps: GetLessonVideoStatusDeps): GetLessonVideoStatusUseCase =>
  (lessonId: number): Promise<LessonVideoStatusDto> =>
    deps.withUoW(
      { repos: { lessons: true }, mode: 'read' },
      (repos): LessonVideoStatusDto => {
        const lesson = repos.lessons.findById(lessonId);
        if (lesson === null) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError(`Lesson ${lessonId} not found`);
        }
        return Object.freeze({
          lessonId: lesson.id,
          videoStatus: lesson.videoStatus,
          videoDuration: lesson.videoDuration,
        });
      },
    );
