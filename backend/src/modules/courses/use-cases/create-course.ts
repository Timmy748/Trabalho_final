import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.ts';
import { conflictError, notFoundError, validationError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { CourseDto, CreateCourseInput } from '../dtos.ts';
import type { CoursesUnitOfWork } from '../repository.ts';

export interface CreateCourseDeps {
  readonly withUoW: CoursesUnitOfWork;
  readonly now?: () => string;
}

export type CreateCourseUseCase = (input: CreateCourseInput) => Promise<CourseDto>;

const slugifyCourseName = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * Creates a new course and links optional categories, failing with 409 Conflict
 * if the slug already exists or 404 Not Found if any referenced category is missing.
 */
export const createCreateCourseUseCase =
  (deps: CreateCourseDeps): CreateCourseUseCase =>
  (input: CreateCourseInput): Promise<CourseDto> => {
    const resolvedSlug = input.slug ?? slugifyCourseName(input.name);
    if (resolvedSlug.length === 0) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw validationError('Invalid course data', [
        {
          path: 'slug',
          code: 'non_empty',
          message: 'Unable to derive a valid slug from course name',
        },
      ]);
    }

    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { courses: true }, mode: 'immediate' }, (repos) => {
      const result = ((): ReturnType<typeof repos.courses.createCourse> => {
        try {
          return repos.courses.createCourse({
            name: input.name,
            slug: resolvedSlug,
            description: input.description,
            thumbnailUrl: input.thumbnailUrl ?? null,
            ...(input.categoryIds !== undefined ? { categoryIds: input.categoryIds } : {}),
            nowIso,
          });
        } catch (error: unknown) {
          if (isSqliteUniqueConstraintError(error)) {
            // eslint-disable-next-line @typescript-eslint/only-throw-error
            throw conflictError(`Course slug "${resolvedSlug}" already exists`);
          }
          throw error;
        }
      })();

      if (!result.ok) {
        if (result.reason === 'categories_not_found') {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError(
            `Category(ies) not found: ${result.missingCategoryIds.join(', ')}`,
          );
        }
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError('Course not found');
      }

      return result.course;
    });
  };
