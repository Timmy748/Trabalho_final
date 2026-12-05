import type {
  CourseDetailsDto,
  CourseDto,
  CoursesListDto,
  CreateCourseRequest,
  ListCoursesQuery,
  PublishCourseLessonsRequest,
  PublishCourseLessonsResultDto,
  UpdateCourseRequest,
} from '@/types/api';
import { requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';

export const useGetCourses = (): ApiOperation<[query?: ListCoursesQuery], CoursesListDto> =>
  useApiOperation((query?: ListCoursesQuery) =>
    requestJson<CoursesListDto>('/courses', {
      ...(query !== undefined ? { query } : {}),
    }),
  );

export const useGetCourseBySlug = (): ApiOperation<[slug: string], CourseDetailsDto> =>
  useApiOperation((slug: string) =>
    requestJson<CourseDetailsDto>(`/courses/${encodeURIComponent(slug)}`),
  );

export const usePostCourse = (): ApiOperation<[body: CreateCourseRequest], CourseDto> =>
  useApiOperation((body: CreateCourseRequest) =>
    requestJson<CourseDto>('/courses', {
      method: 'POST',
      body,
    }),
  );

export const usePatchCourse = (): ApiOperation<
  [courseId: number, body: UpdateCourseRequest],
  CourseDto
> =>
  useApiOperation((courseId: number, body: UpdateCourseRequest) =>
    requestJson<CourseDto>(`/courses/${courseId}`, {
      method: 'PATCH',
      body,
    }),
  );

export const usePatchCourseLessonsPublish = (): ApiOperation<
  [courseId: number, body: PublishCourseLessonsRequest],
  PublishCourseLessonsResultDto
> =>
  useApiOperation((courseId: number, body: PublishCourseLessonsRequest) =>
    requestJson<PublishCourseLessonsResultDto>(`/courses/${courseId}/lessons/publish`, {
      method: 'PATCH',
      body,
    }),
  );

export const useDeleteCourse = (): ApiOperation<[courseId: number], undefined> =>
  useApiOperation((courseId: number) =>
    requestJson<undefined>(`/courses/${courseId}`, {
      method: 'DELETE',
    }),
  );
