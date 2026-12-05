import { notFoundError } from '../../../shared/errors.ts';
import type { ModulesUnitOfWork } from './types.ts';

export interface DeleteModuleDeps {
  readonly withUoW: ModulesUnitOfWork;
}

/**
 * Deletes an existing module by ID, failing with 404 Not Found if it does not exist.
 */
export const createDeleteModuleUseCase =
  (deps: DeleteModuleDeps): ((moduleId: number) => Promise<void>) =>
  (moduleId: number): Promise<void> =>
    deps.withUoW({ repos: { modules: true }, mode: 'immediate' }, (repos) => {
      const deleted = repos.modules.deleteModule(moduleId);
      if (!deleted) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Module ${moduleId} not found`);
      }
    });
