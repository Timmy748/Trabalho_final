import { forbiddenError, notFoundError, unauthorizedError } from '../../../shared/errors.js';
import type { LessonAuthUser, LessonWithCourseDto } from '../dtos.js';
import type { LessonsRepository } from '../repository.js';

export interface LessonSlugAccessInput {
  readonly slug: string;
  readonly auth?: LessonAuthUser | undefined;
  readonly nowIso: string;
}

/**
 * Resolves a lesson by slug and enforces Stage 2 visibility and entitlement rules:
 * - Missing lesson -> 404 Not Found
 * - Admin (`auth.role === 'admin'`) -> full access regardless of published/plan
 * - Unpublished lesson for non-admin -> 404 Not Found
 * - Free & published lesson -> allowed for anonymous visitors and all users
 * - Paid & published lesson -> requires authenticated user (401) with active plan covering the course (403)
 */
export const resolveAccessibleLessonBySlug = (
  repo: LessonsRepository,
  input: LessonSlugAccessInput,
): LessonWithCourseDto => {
  const lesson = repo.findBySlugWithCourse(input.slug);
  if (lesson === null) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw notFoundError(`Lesson "${input.slug}" not found`);
  }

  if (input.auth?.role === 'admin') {
    return lesson;
  }

  if (!lesson.published) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw notFoundError(`Lesson "${input.slug}" not found`);
  }

  if (lesson.isFree) {
    return lesson;
  }

  if (input.auth === undefined) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw unauthorizedError('Authentication required to access this lesson');
  }

  const hasActivePlan = repo.hasActivePlanAccessForCourse(
    input.auth.userId,
    lesson.courseId,
    input.nowIso,
  );
  if (!hasActivePlan) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw forbiddenError('Active plan required to access this lesson');
  }

  return lesson;
};
