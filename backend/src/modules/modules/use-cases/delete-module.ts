import { notFoundError } from '../../../shared/errors.ts';
import type { ModulesUnitOfWork } from './types.ts';

export interface DeleteModuleDeps {
  readonly withUoW: ModulesUnitOfWork;
}

export const createDeleteModuleUseCase =
  (deps: DeleteModuleDeps): ((moduleId: number) => Promise<void>) =>
  (moduleId: number): Promise<void> =>
    deps.withUoW({ repos: { modules: true }, mode: 'immediate' }, (repos) => {
      const deleted = repos.modules.deleteModule(moduleId);
      if (!deleted) {
        throw notFoundError(`Module ${moduleId} not found`);
      }
    });
