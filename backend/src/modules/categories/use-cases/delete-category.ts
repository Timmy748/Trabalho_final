import { notFoundError } from '../../../shared/errors.ts';
import type { CategoriesUnitOfWork } from './types.ts';

export interface DeleteCategoryDeps {
  readonly withUoW: CategoriesUnitOfWork;
}

export const createDeleteCategoryUseCase =
  (deps: DeleteCategoryDeps): ((categoryId: number) => Promise<void>) =>
  (categoryId: number): Promise<void> =>
    deps.withUoW({ repos: { categories: true }, mode: 'immediate' }, (repos) => {
      const deleted = repos.categories.deleteCategory(categoryId);
      if (!deleted) {
        throw notFoundError(`Category ${categoryId} not found`);
      }
    });
