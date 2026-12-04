import type { CategoryDto } from '../dtos.js';
import type { CategoriesUnitOfWork } from './types.js';

export interface ListCategoriesDeps {
  readonly withUoW: CategoriesUnitOfWork;
}

/**
 * Lists all categories ordered alphabetically by name.
 */
export const createListCategoriesUseCase =
  (deps: ListCategoriesDeps): (() => Promise<readonly CategoryDto[]>) =>
  (): Promise<readonly CategoryDto[]> =>
    deps.withUoW({ repos: { categories: true }, mode: 'read' }, (repos) =>
      repos.categories.listCategories(),
    );
