import type { UoWTransactionMode } from '../../../infra/db/uow.js';
import type { LessonsRepository } from '../repository.js';

export interface LessonsUoWRepos {
  readonly lessons: LessonsRepository;
}

export type LessonsUnitOfWork = <TResult>(
  selectionOrOptions:
    | { readonly lessons: true }
    | {
        readonly repos: { readonly lessons: true };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: LessonsUoWRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;
