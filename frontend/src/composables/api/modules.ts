import type {
  CreateModuleRequest,
  ModuleDto,
  ModulesListDto,
  ReorderModulesRequest,
  UpdateModuleRequest,
} from '@/types/api';
import { requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';

export const useGetCourseModules = (): ApiOperation<[slug: string], ModulesListDto> =>
  useApiOperation((slug: string) =>
    requestJson<ModulesListDto>(`/courses/${encodeURIComponent(slug)}/modules`),
  );

export const usePostCourseModule = (): ApiOperation<
  [courseId: number, body: CreateModuleRequest],
  ModuleDto
> =>
  useApiOperation((courseId: number, body: CreateModuleRequest) =>
    requestJson<ModuleDto>(`/courses/${courseId}/modules`, {
      method: 'POST',
      body,
    }),
  );

export const usePatchModule = (): ApiOperation<
  [moduleId: number, body: UpdateModuleRequest],
  ModuleDto
> =>
  useApiOperation((moduleId: number, body: UpdateModuleRequest) =>
    requestJson<ModuleDto>(`/modules/${moduleId}`, {
      method: 'PATCH',
      body,
    }),
  );

export const usePatchModulesReorder = (): ApiOperation<
  [courseId: number, body: ReorderModulesRequest],
  ModulesListDto
> =>
  useApiOperation((courseId: number, body: ReorderModulesRequest) =>
    requestJson<ModulesListDto>(`/courses/${courseId}/modules/reorder`, {
      method: 'PATCH',
      body,
    }),
  );

export const useDeleteModule = (): ApiOperation<[moduleId: number], undefined> =>
  useApiOperation((moduleId: number) =>
    requestJson<undefined>(`/modules/${moduleId}`, {
      method: 'DELETE',
    }),
  );
