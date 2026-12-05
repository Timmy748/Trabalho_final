import type {
  CourseProgressDto,
  UpdateWatchedSecondsRequest,
  UserLessonProgressDto,
} from '@/types/api';
import { requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';

export const useGetCourseProgress = (): ApiOperation<[slug: string], CourseProgressDto> =>
  useApiOperation((slug: string) =>
    requestJson<CourseProgressDto>(`/courses/${encodeURIComponent(slug)}/progress`),
  );

export const usePatchLessonProgress = (): ApiOperation<
  [lessonId: number, body: UpdateWatchedSecondsRequest],
  UserLessonProgressDto
> =>
  useApiOperation((lessonId: number, body: UpdateWatchedSecondsRequest) =>
    requestJson<UserLessonProgressDto>(`/lessons/${lessonId}/progress`, {
      method: 'PATCH',
      body,
    }),
  );

export const usePostLessonComplete = (): ApiOperation<[lessonId: number], UserLessonProgressDto> =>
  useApiOperation((lessonId: number) =>
    requestJson<UserLessonProgressDto>(`/lessons/${lessonId}/complete`, {
      method: 'POST',
    }),
  );

export const useDeleteLessonComplete = (): ApiOperation<[lessonId: number], UserLessonProgressDto> =>
  useApiOperation((lessonId: number) =>
    requestJson<UserLessonProgressDto>(`/lessons/${lessonId}/complete`, {
      method: 'DELETE',
    }),
  );
