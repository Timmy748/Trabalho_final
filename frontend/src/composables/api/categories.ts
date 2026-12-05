import type {
  CategoriesListDto,
  CategoryDto,
  CreateCategoryRequest,
  UpdateCategoryRequest,
} from '@/types/api';
import { requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';

export const useGetCategories = (): ApiOperation<[], CategoriesListDto> =>
  useApiOperation(() => requestJson<CategoriesListDto>('/categories'));

export const usePostCategory = (): ApiOperation<[body: CreateCategoryRequest], CategoryDto> =>
  useApiOperation((body: CreateCategoryRequest) =>
    requestJson<CategoryDto>('/categories', {
      method: 'POST',
      body,
    }),
  );

export const usePatchCategory = (): ApiOperation<
  [categoryId: number, body: UpdateCategoryRequest],
  CategoryDto
> =>
  useApiOperation((categoryId: number, body: UpdateCategoryRequest) =>
    requestJson<CategoryDto>(`/categories/${categoryId}`, {
      method: 'PATCH',
      body,
    }),
  );

export const useDeleteCategory = (): ApiOperation<[categoryId: number], undefined> =>
  useApiOperation((categoryId: number) =>
    requestJson<undefined>(`/categories/${categoryId}`, {
      method: 'DELETE',
    }),
  );
