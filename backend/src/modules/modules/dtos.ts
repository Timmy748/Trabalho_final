export interface ModuleDto {
  readonly id: number;
  readonly courseId: number;
  readonly title: string;
  readonly order: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ModulesListDto {
  readonly modules: readonly ModuleDto[];
}

export interface CreateModuleInputDto {
  readonly courseId: number;
  readonly title: string;
  readonly order?: number;
}

export interface UpdateModuleInputDto {
  readonly id: number;
  readonly title: string;
}

export interface ReorderModulesInputDto {
  readonly courseId: number;
  readonly moduleIds: readonly number[];
}
