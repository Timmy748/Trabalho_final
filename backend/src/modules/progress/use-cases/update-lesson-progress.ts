import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { UpdateLessonProgressInputDto, UserLessonProgressDto } from '../dtos.ts';
import { assertLessonAccess } from './lesson-access.ts';
import type { ProgressUnitOfWork } from './types.ts';

export interface UpdateLessonProgressDeps {
  readonly withUoW: ProgressUnitOfWork;
  readonly now?: () => string;
}

export type UpdateLessonProgressUseCase = (
  input: UpdateLessonProgressInputDto,
) => Promise<UserLessonProgressDto>;

/**
 * Updates `watched_seconds` for a lesson after verifying existence, publication,
 * and student/admin access, preserving existing completion status.
 */
export const createUpdateLessonProgressUseCase =
  (deps: UpdateLessonProgressDeps): UpdateLessonProgressUseCase =>
  (input: UpdateLessonProgressInputDto): Promise<UserLessonProgressDto> => {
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

        return repos.progress.upsertWatchedSeconds(
          input.userId,
          input.lessonId,
          input.watchedSeconds,
          nowIso,
        );
      },
    );
  };
