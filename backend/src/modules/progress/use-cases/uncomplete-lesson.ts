import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { LessonCompletionInputDto, UserLessonProgressDto } from '../dtos.ts';
import { assertLessonAccess } from './lesson-access.ts';
import type { ProgressUnitOfWork } from './types.ts';

export interface UncompleteLessonDeps {
  readonly withUoW: ProgressUnitOfWork;
  readonly now?: () => string;
}

export type UncompleteLessonUseCase = (
  input: LessonCompletionInputDto,
) => Promise<UserLessonProgressDto>;

/**
 * Unmarks lesson completion for the authenticated user (`completed = 0`, `completed_at = NULL`)
 * while preserving `watched_seconds`.
 */
export const createUncompleteLessonUseCase =
  (deps: UncompleteLessonDeps): UncompleteLessonUseCase =>
  (input: LessonCompletionInputDto): Promise<UserLessonProgressDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW(
      { repos: { progress: true }, mode: 'immediate' },
      (repos): UserLessonProgressDto => {
        assertLessonAccess(repos.progress, {
          userId: input.userId,
          role: input.role,
          lessonId: input.lessonId,
          nowIso,
        });

        return repos.progress.unmarkCompleted(input.userId, input.lessonId, nowIso);
      },
    );
  };
