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
