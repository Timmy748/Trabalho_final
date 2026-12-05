import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.ts';
import { conflictError, notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { CategoryDto, UpdateCategoryInputDto } from '../dtos.ts';
import type { CategoriesUnitOfWork } from './types.ts';

export interface UpdateCategoryDeps {
  readonly withUoW: CategoriesUnitOfWork;
  readonly now?: () => string;
}

/**
 * Updates an existing category name, failing with 404 Not Found if missing
 * or 409 Conflict if the target name is already used by another category.
 */
export const createUpdateCategoryUseCase =
  (deps: UpdateCategoryDeps): ((input: UpdateCategoryInputDto) => Promise<CategoryDto>) =>
  (input: UpdateCategoryInputDto): Promise<CategoryDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { categories: true }, mode: 'immediate' }, (repos) => {
      try {
        const updated = repos.categories.updateCategory(input.id, input.name, nowIso);
        if (updated === null) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError(`Category ${input.id} not found`);
        }
        return updated;
      } catch (error: unknown) {
        if (isSqliteUniqueConstraintError(error)) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw conflictError(`Category "${input.name}" already exists`);
        }
        throw error;
      }
    });
  };
