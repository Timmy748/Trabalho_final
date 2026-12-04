import { nowSaoPauloIso } from '../../../shared/time.js';
import type { ModuleDto, ReorderModulesInputDto } from '../dtos.js';
import type { ModulesUnitOfWork } from './types.js';

export interface ReorderModulesDeps {
  readonly withUoW: ModulesUnitOfWork;
  readonly now?: () => string;
}

/**
 * Reorders all modules of a course in a single transaction, assigning sequential
 * `"order"` values (`1..n`) after validating course existence, uniqueness, and ownership.
 */
export const createReorderModulesUseCase =
  (deps: ReorderModulesDeps): ((input: ReorderModulesInputDto) => Promise<readonly ModuleDto[]>) =>
  (input: ReorderModulesInputDto): Promise<readonly ModuleDto[]> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { modules: true }, mode: 'immediate' }, (repos) =>
      repos.modules.reorderModules(input.courseId, input.moduleIds, nowIso),
    );
  };
