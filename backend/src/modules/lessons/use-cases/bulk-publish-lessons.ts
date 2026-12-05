import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { BulkPublishLessonsInputDto, BulkPublishLessonsResultDto } from '../dtos.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface BulkPublishLessonsDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly now?: () => string;
}

export type BulkPublishLessonsUseCase = (
  input: BulkPublishLessonsInputDto,
) => Promise<BulkPublishLessonsResultDto>;

/**
 * Atomically publishes or unpublishes a batch of lessons.
 * Fails with 404 if any lesson is missing, or 409 Conflict (updating zero rows)
 * if `published === true` and any target lesson has `video_status` in `processing` or `failed`.
 */
export const createBulkPublishLessonsUseCase =
  (deps: BulkPublishLessonsDeps): BulkPublishLessonsUseCase =>
  (input: BulkPublishLessonsInputDto): Promise<BulkPublishLessonsResultDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW(
      { repos: { lessons: true }, mode: 'immediate' },
      (repos): BulkPublishLessonsResultDto => {
        const lessons = repos.lessons.bulkSetPublished(
          input.lessonIds,
          input.published,
          nowIso,
        );
        return Object.freeze({
          published: input.published,
          updatedCount: lessons.length,
          lessons,
        });
      },
    );
  };
