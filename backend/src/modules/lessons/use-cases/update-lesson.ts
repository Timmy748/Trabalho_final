import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { LessonDto, UpdateLessonInputDto } from '../dtos.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface UpdateLessonDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly now?: () => string;
}

export type UpdateLessonUseCase = (input: UpdateLessonInputDto) => Promise<LessonDto>;

export const createUpdateLessonUseCase =
  (deps: UpdateLessonDeps): UpdateLessonUseCase =>
  (input: UpdateLessonInputDto): Promise<LessonDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): LessonDto => {
      const updated = repos.lessons.updateLesson(input.lessonId, input.patch, nowIso);
      if (updated === null) {
        throw notFoundError(`Lesson ${input.lessonId} not found`);
      }
      return updated;
    });
  };
