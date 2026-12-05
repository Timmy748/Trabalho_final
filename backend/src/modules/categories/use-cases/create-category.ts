import { isSqliteUniqueConstraintError } from '../../../infra/db/helpers.ts';
import { conflictError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { CategoryDto, CreateCategoryInputDto } from '../dtos.ts';
import type { CategoriesUnitOfWork } from './types.ts';

export interface CreateCategoryDeps {
  readonly withUoW: CategoriesUnitOfWork;
  readonly now?: () => string;
}

export const createCreateCategoryUseCase =
  (deps: CreateCategoryDeps): ((input: CreateCategoryInputDto) => Promise<CategoryDto>) =>
  (input: CreateCategoryInputDto): Promise<CategoryDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { categories: true }, mode: 'immediate' }, (repos) => {
      try {
        return repos.categories.createCategory(input.name, nowIso);
      } catch (error: unknown) {
        if (isSqliteUniqueConstraintError(error)) {
          throw conflictError(`Category "${input.name}" already exists`);
        }
        throw error;
      }
    });
  };
