import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { ModuleDto, UpdateModuleInputDto } from '../dtos.ts';
import type { ModulesUnitOfWork } from './types.ts';

export interface UpdateModuleDeps {
  readonly withUoW: ModulesUnitOfWork;
  readonly now?: () => string;
}

export const createUpdateModuleUseCase =
  (deps: UpdateModuleDeps): ((input: UpdateModuleInputDto) => Promise<ModuleDto>) =>
  (input: UpdateModuleInputDto): Promise<ModuleDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { modules: true }, mode: 'immediate' }, (repos) => {
      const updated = repos.modules.updateModule(input.id, input.title, nowIso);
      if (updated === null) {
        throw notFoundError(`Module ${input.id} not found`);
      }
      return updated;
    });
  };
