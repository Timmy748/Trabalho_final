import { notFoundError } from '../../../shared/errors.js';
import { nowSaoPauloIso } from '../../../shared/time.js';
import type { ModuleDto, UpdateModuleInputDto } from '../dtos.js';
import type { ModulesUnitOfWork } from './types.js';

export interface UpdateModuleDeps {
  readonly withUoW: ModulesUnitOfWork;
  readonly now?: () => string;
}

/**
 * Updates an existing module title, failing with 404 Not Found if missing.
 */
export const createUpdateModuleUseCase =
  (deps: UpdateModuleDeps): ((input: UpdateModuleInputDto) => Promise<ModuleDto>) =>
  (input: UpdateModuleInputDto): Promise<ModuleDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { modules: true }, mode: 'immediate' }, (repos) => {
      const updated = repos.modules.updateModule(input.id, input.title, nowIso);
      if (updated === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Module ${input.id} not found`);
      }
      return updated;
    });
  };
