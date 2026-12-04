import { forbiddenError, notFoundError } from '../../../shared/errors.js';
import type { ProgressRepository } from '../repository.js';

export interface LessonAccessCheckInput {
  readonly userId: number;
  readonly role: string;
  readonly lessonId: number;
  readonly nowIso: string;
}

/**
 * Verifies that the target lesson exists and is published (unless caller is admin),
 * and that the caller has access (free lesson, admin role, or active plan covering the course).
 */
export const assertLessonAccess = (
  repo: ProgressRepository,
  input: LessonAccessCheckInput,
): void => {
  const lesson = repo.lessonExistsAndAccessible(input.lessonId);
  if (lesson === null || (!lesson.published && input.role !== 'admin')) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw notFoundError(`Lesson ${input.lessonId} not found`);
  }

  if (lesson.isFree || input.role === 'admin') {
    return;
  }

  const hasAccess = repo.hasActivePlanAccess(input.userId, lesson.courseId, input.nowIso);
  if (!hasAccess) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw forbiddenError('Active plan required to access this lesson');
  }
};
