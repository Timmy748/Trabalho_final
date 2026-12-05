import { conflictError, notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { PublishCourseLessonsInput, PublishCourseLessonsResultDto } from '../dtos.ts';
import type { CoursesUnitOfWork } from '../repository.ts';

export interface PublishCourseLessonsDeps {
  readonly withUoW: CoursesUnitOfWork;
  readonly now?: () => string;
}

export type PublishCourseLessonsUseCase = (
  input: PublishCourseLessonsInput,
) => Promise<PublishCourseLessonsResultDto>;

/**
 * Publishes or unpublishes all lessons belonging to a course in a single transaction.
 * When `published` is true and any lesson has `video_status` in `'processing'` or `'failed'`,
 * refuses the entire batch with 409 Conflict without modifying any lessons.
 */
export const createPublishCourseLessonsUseCase =
  (deps: PublishCourseLessonsDeps): PublishCourseLessonsUseCase =>
  (input: PublishCourseLessonsInput): Promise<PublishCourseLessonsResultDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { courses: true }, mode: 'immediate' }, (repos) => {
      const result = repos.courses.setCourseLessonsPublished(
        input.courseId,
        input.published,
        nowIso,
      );

      if (!result.ok) {
        if (result.reason === 'course_not_found') {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError(`Course ${input.courseId} not found`);
        }
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw conflictError(
          `Cannot publish course ${input.courseId}: lesson(s) ${result.blockingLessonIds.join(', ')} have video_status in processing or failed`,
        );
      }

      return Object.freeze({
        courseId: input.courseId,
        published: input.published,
        updatedCount: result.updatedCount,
      });
    });
  };
