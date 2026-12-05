import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.ts';
import { conflictError, notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { CourseDto, UpdateCourseInput } from '../dtos.ts';
import type { CoursesUnitOfWork } from '../repository.ts';

export interface UpdateCourseDeps {
  readonly withUoW: CoursesUnitOfWork;
  readonly now?: () => string;
}

export type UpdateCourseUseCase = (input: UpdateCourseInput) => Promise<CourseDto>;

export const createUpdateCourseUseCase =
  (deps: UpdateCourseDeps): UpdateCourseUseCase =>
  (input: UpdateCourseInput): Promise<CourseDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { courses: true }, mode: 'immediate' }, (repos) => {
      const result = ((): ReturnType<typeof repos.courses.updateCourse> => {
        try {
          return repos.courses.updateCourse(
            input.courseId,
            {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.slug !== undefined ? { slug: input.slug } : {}),
              ...(input.description !== undefined ? { description: input.description } : {}),
              ...(input.thumbnailUrl !== undefined ? { thumbnailUrl: input.thumbnailUrl } : {}),
              ...(input.categoryIds !== undefined ? { categoryIds: input.categoryIds } : {}),
            },
            nowIso,
          );
        } catch (error: unknown) {
          if (isSqliteUniqueConstraintError(error)) {
            throw conflictError(`Course slug "${input.slug ?? ''}" already exists`);
          }
          throw error;
        }
      })();

      if (!result.ok) {
        if (result.reason === 'categories_not_found') {
          throw notFoundError(
            `Category(ies) not found: ${result.missingCategoryIds.join(', ')}`,
          );
        }
        throw notFoundError(`Course ${input.courseId} not found`);
      }

      return result.course;
    });
  };
