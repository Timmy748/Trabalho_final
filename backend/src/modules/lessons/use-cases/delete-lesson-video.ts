import type { StorageAdapter } from '../../../adapters/storage.ts';
import { conflictError, notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface DeleteLessonVideoDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly storage: Pick<StorageAdapter, 'deleteLessonVideos'>;
  readonly now?: () => string;
}

export type DeleteLessonVideoUseCase = (lessonId: number) => Promise<void>;

export const createDeleteLessonVideoUseCase =
  (deps: DeleteLessonVideoDeps): DeleteLessonVideoUseCase =>
  async (lessonId: number): Promise<void> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    await deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): void => {
      const lesson = repos.lessons.findById(lessonId);
      if (lesson === null) {
        throw notFoundError(`Lesson ${lessonId} not found`);
      }
      if (lesson.videoStatus === 'processing') {
        throw conflictError(`Cannot delete video while lesson ${lessonId} is processing`);
      }
      repos.lessons.clearLessonVideo(lessonId, nowIso);
    });

    await deps.storage.deleteLessonVideos(lessonId);
  };
