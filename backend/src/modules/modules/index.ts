export type {
  CreateModuleInputDto,
  ModuleDto,
  ModulesListDto,
  ReorderModulesInputDto,
  UpdateModuleInputDto,
} from './dtos.ts';
export {
  createModulesRepository,
  type CreateModuleRecordInput,
  type ModulesRepository,
} from './repository.ts';
export { registerModulesRoutes, type ModulesRoutesDeps } from './routes.ts';
export {
  courseIdParamSchema,
  courseModulesSlugParamSchema,
  createModuleBodySchema,
  moduleIdParamSchema,
  reorderModulesBodySchema,
  updateModuleBodySchema,
} from './schemas.ts';
export { createCreateModuleUseCase, type CreateModuleDeps } from './use-cases/create-module.ts';
export { createDeleteModuleUseCase, type DeleteModuleDeps } from './use-cases/delete-module.ts';
export { createListModulesUseCase, type ListModulesDeps } from './use-cases/list-modules.ts';
export { createReorderModulesUseCase, type ReorderModulesDeps } from './use-cases/reorder-modules.ts';
export type { ModulesUnitOfWork, ModulesUoWRepos } from './use-cases/types.ts';
export { createUpdateModuleUseCase, type UpdateModuleDeps } from './use-cases/update-module.ts';
