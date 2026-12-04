import type { StorageAdapter } from '../../../adapters/storage.js';
import { notFoundError } from '../../../shared/errors.js';
import type { LessonsUnitOfWork } from './types.js';

export interface DeleteLessonDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly storage: Pick<StorageAdapter, 'deleteLessonVideos'>;
}

export type DeleteLessonUseCase = (lessonId: number) => Promise<void>;

/**
 * Deletes a lesson row inside a Unit of Work transaction and removes its
 * HLS video directory from storage after the transaction commits.
 */
export const createDeleteLessonUseCase =
  (deps: DeleteLessonDeps): DeleteLessonUseCase =>
  async (lessonId: number): Promise<void> => {
    await deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): void => {
      const deleted = repos.lessons.deleteLesson(lessonId);
      if (!deleted) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Lesson ${lessonId} not found`);
      }
    });

    await deps.storage.deleteLessonVideos(lessonId);
  };
