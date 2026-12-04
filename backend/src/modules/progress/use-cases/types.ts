import type { UoWTransactionMode } from '../../../infra/db/uow.js';
import type { ProgressRepository } from '../repository.js';

export interface ProgressUoWRepos {
  readonly progress: ProgressRepository;
}

export type ProgressUnitOfWork = <TResult>(
  selectionOrOptions:
    | { readonly progress: true }
    | {
        readonly repos: { readonly progress: true };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: ProgressUoWRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;
