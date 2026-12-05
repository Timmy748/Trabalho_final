import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { ReorderLessonsInputDto, ReorderLessonsResultDto } from '../dtos.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface ReorderLessonsDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly now?: () => string;
}

export type ReorderLessonsUseCase = (
  input: ReorderLessonsInputDto,
) => Promise<ReorderLessonsResultDto>;

/**
 * Reorders lessons and optionally moves them into the target module,
 * assigning sequential 1..n order indices inside a single transaction.
 */
export const createReorderLessonsUseCase =
  (deps: ReorderLessonsDeps): ReorderLessonsUseCase =>
  (input: ReorderLessonsInputDto): Promise<ReorderLessonsResultDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW(
      { repos: { lessons: true }, mode: 'immediate' },
      (repos): ReorderLessonsResultDto => {
        const lessons = repos.lessons.reorderAndMoveLessons(
          input.moduleId,
          input.lessonIds,
          nowIso,
        );
        return Object.freeze({
          moduleId: input.moduleId,
          lessons,
        });
      },
    );
  };
