import type {
  AdminUpdateUserRequest,
  AssignUserPlanRequest,
  DeleteMeResponseDto,
  ListUsersQuery,
  PaginatedUsersDto,
  PublicUserDto,
  UpdateMeRequest,
  UserPlanDto,
  UserWithActivePlanDto,
} from '@/types/api';
import { requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';
import { useAuthSession } from './useAuthSession';

export const useGetUsersMe = (): ApiOperation<[], UserWithActivePlanDto> =>
  useApiOperation(async (): Promise<UserWithActivePlanDto> => {
    const user = await requestJson<UserWithActivePlanDto>('/users/me');
    useAuthSession().setSessionUser(user);
    return user;
  });

export const useGetAuth = useGetUsersMe;

export const usePatchUsersMe = (): ApiOperation<[body: UpdateMeRequest], PublicUserDto> =>
  useApiOperation(async (body: UpdateMeRequest): Promise<PublicUserDto> => {
    const session = useAuthSession();
    const updated = await requestJson<PublicUserDto>('/users/me', {
      method: 'PATCH',
      body,
    });
    const currentActivePlan = session.user.value?.active_plan ?? null;
    session.setSessionUser(
      'active_plan' in updated
        ? updated
        : { ...updated, active_plan: currentActivePlan },
    );
    return updated;
  });

export const useDeleteUsersMe = (): ApiOperation<[], DeleteMeResponseDto> =>
  useApiOperation(async (): Promise<DeleteMeResponseDto> => {
    const result = await requestJson<DeleteMeResponseDto>('/users/me', {
      method: 'DELETE',
    });
    useAuthSession().clearSession();
    return result;
  });

export const useGetUsers = (): ApiOperation<[query?: ListUsersQuery], PaginatedUsersDto> =>
  useApiOperation((query?: ListUsersQuery) =>
    requestJson<PaginatedUsersDto>('/users', {
      ...(query !== undefined ? { query } : {}),
    }),
  );

export const useGetUserById = (): ApiOperation<[userId: number], UserWithActivePlanDto> =>
  useApiOperation((userId: number) =>
    requestJson<UserWithActivePlanDto>(`/users/${userId}`),
  );

export const usePatchUser = (): ApiOperation<
  [userId: number, body: AdminUpdateUserRequest],
  PublicUserDto
> =>
  useApiOperation((userId: number, body: AdminUpdateUserRequest) =>
    requestJson<PublicUserDto>(`/users/${userId}`, {
      method: 'PATCH',
      body,
    }),
  );

export const usePostUserPlan = (): ApiOperation<
  [userId: number, body: AssignUserPlanRequest],
  UserPlanDto
> =>
  useApiOperation((userId: number, body: AssignUserPlanRequest) =>
    requestJson<UserPlanDto>(`/users/${userId}/plan`, {
      method: 'POST',
      body,
    }),
  );
