import { notFoundError } from '../../../shared/errors.ts';
import type { ModuleDto } from '../dtos.ts';
import type { ModulesUnitOfWork } from './types.ts';

export interface ListModulesDeps {
  readonly withUoW: ModulesUnitOfWork;
}

/**
 * Lists all modules of a course ordered by `"order" ASC, id ASC`,
 * failing with 404 Not Found if the course does not exist.
 */
export const createListModulesUseCase =
  (deps: ListModulesDeps): ((courseId: number) => Promise<readonly ModuleDto[]>) =>
  (courseId: number): Promise<readonly ModuleDto[]> =>
    deps.withUoW({ repos: { modules: true }, mode: 'read' }, (repos) => {
      if (!repos.modules.courseExists(courseId)) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw notFoundError(`Course ${courseId} not found`);
      }
      return repos.modules.listByCourseId(courseId);
    });
