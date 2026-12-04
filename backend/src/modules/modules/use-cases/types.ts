import type { UoWTransactionMode } from '../../../infra/db/uow.js';
import type { ModulesRepository } from '../repository.js';

export interface ModulesUoWRepos {
  readonly modules: ModulesRepository;
}

export type ModulesUnitOfWork = <TResult>(
  selectionOrOptions:
    | { readonly modules: true }
    | {
        readonly repos: { readonly modules: true };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: ModulesUoWRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;
