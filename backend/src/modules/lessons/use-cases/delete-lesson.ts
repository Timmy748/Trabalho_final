import type { StorageAdapter } from '../../../adapters/storage.ts';
import { notFoundError } from '../../../shared/errors.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface DeleteLessonDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly storage: Pick<StorageAdapter, 'deleteLessonVideos'>;
}

export type DeleteLessonUseCase = (lessonId: number) => Promise<void>;

export const createDeleteLessonUseCase =
  (deps: DeleteLessonDeps): DeleteLessonUseCase =>
  async (lessonId: number): Promise<void> => {
    await deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): void => {
      const deleted = repos.lessons.deleteLesson(lessonId);
      if (!deleted) {
        throw notFoundError(`Lesson ${lessonId} not found`);
      }
    });

    await deps.storage.deleteLessonVideos(lessonId);
  };
