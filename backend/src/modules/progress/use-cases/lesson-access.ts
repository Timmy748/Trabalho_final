import { forbiddenError, notFoundError } from '../../../shared/errors.ts';
import type { ProgressRepository } from '../repository.ts';

export interface LessonAccessCheckInput {
  readonly userId: number;
  readonly role: string;
  readonly lessonId: number;
  readonly nowIso: string;
}

export const assertLessonAccess = (
  repo: ProgressRepository,
  input: LessonAccessCheckInput,
): void => {
  const lesson = repo.lessonExistsAndAccessible(input.lessonId);
  if (lesson === null || (!lesson.published && input.role !== 'admin')) {
    throw notFoundError(`Lesson ${input.lessonId} not found`);
  }

  if (lesson.isFree || input.role === 'admin') {
    return;
  }

  const hasAccess = repo.hasActivePlanAccess(input.userId, lesson.courseId, input.nowIso);
  if (!hasAccess) {
    throw forbiddenError('Active plan required to access this lesson');
  }
};
