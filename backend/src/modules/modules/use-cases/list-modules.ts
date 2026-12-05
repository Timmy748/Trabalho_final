import { notFoundError } from '../../../shared/errors.ts';
import type { ModuleDto } from '../dtos.ts';
import type { ModulesUnitOfWork } from './types.ts';

export interface ListModulesDeps {
  readonly withUoW: ModulesUnitOfWork;
}

export const createListModulesUseCase =
  (deps: ListModulesDeps): ((courseId: number) => Promise<readonly ModuleDto[]>) =>
  (courseId: number): Promise<readonly ModuleDto[]> =>
    deps.withUoW({ repos: { modules: true }, mode: 'read' }, (repos) => {
      if (!repos.modules.courseExists(courseId)) {
        throw notFoundError(`Course ${courseId} not found`);
      }
      return repos.modules.listByCourseId(courseId);
    });
