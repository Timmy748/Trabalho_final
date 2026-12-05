import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.ts';
import { conflictError, notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { CategoryDto, UpdateCategoryInputDto } from '../dtos.ts';
import type { CategoriesUnitOfWork } from './types.ts';

export interface UpdateCategoryDeps {
  readonly withUoW: CategoriesUnitOfWork;
  readonly now?: () => string;
}

export const createUpdateCategoryUseCase =
  (deps: UpdateCategoryDeps): ((input: UpdateCategoryInputDto) => Promise<CategoryDto>) =>
  (input: UpdateCategoryInputDto): Promise<CategoryDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { categories: true }, mode: 'immediate' }, (repos) => {
      try {
        const updated = repos.categories.updateCategory(input.id, input.name, nowIso);
        if (updated === null) {
          throw notFoundError(`Category ${input.id} not found`);
        }
        return updated;
      } catch (error: unknown) {
        if (isSqliteUniqueConstraintError(error)) {
          throw conflictError(`Category "${input.name}" already exists`);
        }
        throw error;
      }
    });
  };
