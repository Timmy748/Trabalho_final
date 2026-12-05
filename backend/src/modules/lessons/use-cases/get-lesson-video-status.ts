import { notFoundError } from '../../../shared/errors.ts';
import type { LessonVideoStatusDto } from '../dtos.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface GetLessonVideoStatusDeps {
  readonly withUoW: LessonsUnitOfWork;
}

export type GetLessonVideoStatusUseCase = (lessonId: number) => Promise<LessonVideoStatusDto>;

export const createGetLessonVideoStatusUseCase =
  (deps: GetLessonVideoStatusDeps): GetLessonVideoStatusUseCase =>
  (lessonId: number): Promise<LessonVideoStatusDto> =>
    deps.withUoW(
      { repos: { lessons: true }, mode: 'read' },
      (repos): LessonVideoStatusDto => {
        const lesson = repos.lessons.findById(lessonId);
        if (lesson === null) {
          throw notFoundError(`Lesson ${lessonId} not found`);
        }
        return Object.freeze({
          lessonId: lesson.id,
          videoStatus: lesson.videoStatus,
          videoDuration: lesson.videoDuration,
        });
      },
    );
