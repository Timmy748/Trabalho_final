import { notFoundError } from '../../../shared/errors.js';
import type { CategoriesUnitOfWork } from './types.js';

export interface DeleteCategoryDeps {
  readonly withUoW: CategoriesUnitOfWork;
}

/**
 * Deletes an existing category by ID, failing with 404 Not Found if it does not exist.
 */
export const createDeleteCategoryUseCase =
  (deps: DeleteCategoryDeps): ((categoryId: number) => Promise<void>) =>
  (categoryId: number): Promise<void> =>
    deps.withUoW({ repos: { categories: true }, mode: 'immediate' }, (repos) => {
      const deleted = repos.categories.deleteCategory(categoryId);
      if (!deleted) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Category ${categoryId} not found`);
      }
    });
