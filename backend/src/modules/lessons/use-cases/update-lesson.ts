import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { LessonDto, UpdateLessonInputDto } from '../dtos.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface UpdateLessonDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly now?: () => string;
}

export type UpdateLessonUseCase = (input: UpdateLessonInputDto) => Promise<LessonDto>;

/**
 * Updates lesson metadata, content blocks, free flag, published status, or module assignment.
 * Fails with 404 if the lesson or target module does not exist, and 409 on duplicate slug
 * or when publishing a lesson whose video_status is processing or failed.
 */
export const createUpdateLessonUseCase =
  (deps: UpdateLessonDeps): UpdateLessonUseCase =>
  (input: UpdateLessonInputDto): Promise<LessonDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): LessonDto => {
      const updated = repos.lessons.updateLesson(input.lessonId, input.patch, nowIso);
      if (updated === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Lesson ${input.lessonId} not found`);
      }
      return updated;
    });
  };
