import type {
  CreatePlanRequest,
  LinkPlanCoursesRequest,
  PlanDetailsDto,
  PlanDto,
  UpdatePlanRequest,
  UserPlanDto,
} from '@/types/api';
import { requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';
import { useGetUsersMe } from './users';

export const useGetPlans = (): ApiOperation<[], readonly PlanDto[]> =>
  useApiOperation(() => requestJson<readonly PlanDto[]>('/plans'));

export const useGetPlanById = (): ApiOperation<[planId: number], PlanDetailsDto> =>
  useApiOperation((planId: number) => requestJson<PlanDetailsDto>(`/plans/${planId}`));

export const usePostPlan = (): ApiOperation<[body: CreatePlanRequest], PlanDto> =>
  useApiOperation((body: CreatePlanRequest) =>
    requestJson<PlanDto>('/plans', {
      method: 'POST',
      body,
    }),
  );

export const usePatchPlan = (): ApiOperation<
  [planId: number, body: UpdatePlanRequest],
  PlanDto
> =>
  useApiOperation((planId: number, body: UpdatePlanRequest) =>
    requestJson<PlanDto>(`/plans/${planId}`, {
      method: 'PATCH',
      body,
    }),
  );

export const useDeletePlan = (): ApiOperation<[planId: number], undefined> =>
  useApiOperation((planId: number) =>
    requestJson<undefined>(`/plans/${planId}`, {
      method: 'DELETE',
    }),
  );

export const usePostPlanCourses = (): ApiOperation<
  [planId: number, body: LinkPlanCoursesRequest],
  PlanDetailsDto
> =>
  useApiOperation((planId: number, body: LinkPlanCoursesRequest) =>
    requestJson<PlanDetailsDto>(`/plans/${planId}/courses`, {
      method: 'POST',
      body,
    }),
  );

export const useDeletePlanCourse = (): ApiOperation<
  [planId: number, courseId: number],
  undefined
> =>
  useApiOperation((planId: number, courseId: number) =>
    requestJson<undefined>(`/plans/${planId}/courses/${courseId}`, {
      method: 'DELETE',
    }),
  );

export const usePostPlanSubscribe = (): ApiOperation<[planId: number], UserPlanDto> => {
  const getUsersMe = useGetUsersMe();
  return useApiOperation(async (planId: number): Promise<UserPlanDto> => {
    const subscription = await requestJson<UserPlanDto>(`/plans/${planId}/subscribe`, {
      method: 'POST',
    });
    await getUsersMe.execute();
    return subscription;
  });
};
