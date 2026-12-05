import { notFoundError } from '../../../shared/errors.ts';
import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { CreateModuleInputDto, ModuleDto } from '../dtos.ts';
import type { ModulesUnitOfWork } from './types.ts';

export interface CreateModuleDeps {
  readonly withUoW: ModulesUnitOfWork;
  readonly now?: () => string;
}

/**
 * Creates a new module inside a course, appending at `max(order) + 1` when `order` is omitted,
 * and failing with 404 Not Found if the course does not exist.
 */
export const createCreateModuleUseCase =
  (deps: CreateModuleDeps): ((input: CreateModuleInputDto) => Promise<ModuleDto>) =>
  (input: CreateModuleInputDto): Promise<ModuleDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { modules: true }, mode: 'immediate' }, (repos) => {
      if (!repos.modules.courseExists(input.courseId)) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Course ${input.courseId} not found`);
      }

      return repos.modules.createModule({
        courseId: input.courseId,
        title: input.title,
        ...(input.order !== undefined ? { order: input.order } : {}),
        nowIso,
      });
    });
  };
