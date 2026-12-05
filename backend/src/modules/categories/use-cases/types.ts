import type { UoWTransactionMode } from '../../../infra/db/uow.ts';
import type { CategoriesRepository } from '../repository.ts';

export interface CategoriesUoWRepos {
  readonly categories: CategoriesRepository;
}

export type CategoriesUnitOfWork = <TResult>(
  selectionOrOptions:
    | { readonly categories: true }
    | {
        readonly repos: { readonly categories: true };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: CategoriesUoWRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;
