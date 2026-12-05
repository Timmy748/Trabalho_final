export type {
  CreateModuleInputDto,
  ModuleDto,
  ModulesListDto,
  ReorderModulesInputDto,
  UpdateModuleInputDto,
} from './dtos.js';
export {
  createModulesRepository,
  type CreateModuleRecordInput,
  type ModulesRepository,
} from './repository.js';
export { registerModulesRoutes, type ModulesRoutesDeps } from './routes.js';
export {
  courseIdParamSchema,
  courseModulesSlugParamSchema,
  createModuleBodySchema,
  moduleIdParamSchema,
  reorderModulesBodySchema,
  updateModuleBodySchema,
} from './schemas.js';
export { createCreateModuleUseCase, type CreateModuleDeps } from './use-cases/create-module.js';
export { createDeleteModuleUseCase, type DeleteModuleDeps } from './use-cases/delete-module.js';
export { createListModulesUseCase, type ListModulesDeps } from './use-cases/list-modules.js';
export { createReorderModulesUseCase, type ReorderModulesDeps } from './use-cases/reorder-modules.js';
export type { ModulesUnitOfWork, ModulesUoWRepos } from './use-cases/types.js';
export { createUpdateModuleUseCase, type UpdateModuleDeps } from './use-cases/update-module.js';
