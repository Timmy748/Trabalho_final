import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { LessonCompletionInputDto, UserLessonProgressDto } from '../dtos.ts';
import { assertLessonAccess } from './lesson-access.ts';
import type { ProgressUnitOfWork } from './types.ts';

export interface CompleteLessonDeps {
  readonly withUoW: ProgressUnitOfWork;
  readonly now?: () => string;
}

export type CompleteLessonUseCase = (
  input: LessonCompletionInputDto,
) => Promise<UserLessonProgressDto>;

/**
 * Marks a lesson as completed for the authenticated user after verifying
 * lesson existence, publication, and access permissions.
 */
export const createCompleteLessonUseCase =
  (deps: CompleteLessonDeps): CompleteLessonUseCase =>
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

        return repos.progress.markCompleted(input.userId, input.lessonId, nowIso);
      },
    );
  };
