import { forbiddenError, notFoundError, unauthorizedError } from '../../../shared/errors.ts';
import type { LessonAuthUser, LessonWithCourseDto } from '../dtos.ts';
import type { LessonsRepository } from '../repository.ts';

export interface LessonSlugAccessInput {
  readonly slug: string;
  readonly auth?: LessonAuthUser | undefined;
  readonly nowIso: string;
}

export const resolveAccessibleLessonBySlug = (
  repo: LessonsRepository,
  input: LessonSlugAccessInput,
): LessonWithCourseDto => {
  const lesson = repo.findBySlugWithCourse(input.slug);
  if (lesson === null) {
    throw notFoundError(`Lesson "${input.slug}" not found`);
  }

  if (input.auth?.role === 'admin') {
    return lesson;
  }

  if (!lesson.published) {
    throw notFoundError(`Lesson "${input.slug}" not found`);
  }

  if (lesson.isFree) {
    return lesson;
  }

  if (input.auth === undefined) {
    throw unauthorizedError('Authentication required to access this lesson');
  }

  const hasActivePlan = repo.hasActivePlanAccessForCourse(
    input.auth.userId,
    lesson.courseId,
    input.nowIso,
  );
  if (!hasActivePlan) {
    throw forbiddenError('Active plan required to access this lesson');
  }

  return lesson;
};
