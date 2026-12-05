import type { CategoryDto } from '../dtos.ts';
import type { CategoriesUnitOfWork } from './types.ts';

export interface ListCategoriesDeps {
  readonly withUoW: CategoriesUnitOfWork;
}

export const createListCategoriesUseCase =
  (deps: ListCategoriesDeps): (() => Promise<readonly CategoryDto[]>) =>
  (): Promise<readonly CategoryDto[]> =>
    deps.withUoW({ repos: { categories: true }, mode: 'read' }, (repos) =>
      repos.categories.listCategories(),
    );
