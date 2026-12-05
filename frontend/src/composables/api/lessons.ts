import type {
  BulkPublishLessonsRequest,
  BulkPublishLessonsResultDto,
  CreateLessonRequest,
  LessonDto,
  LessonVideoStatusDto,
  LessonWithCourseDto,
  ReorderLessonsRequest,
  ReorderLessonsResultDto,
  UpdateLessonRequest,
  UploadLessonVideoResultDto,
} from '@/types/api';
import { buildApiUrl, requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';

const toVideoFormData = (payload: FormData | File | Blob): FormData => {
  if (payload instanceof FormData) {
    return payload;
  }
  const formData = new FormData();
  formData.append('file', payload);
  return formData;
};

export const useGetLessonBySlug = (): ApiOperation<[slug: string], LessonWithCourseDto> =>
  useApiOperation((slug: string) =>
    requestJson<LessonWithCourseDto>(`/lessons/${encodeURIComponent(slug)}`),
  );

export const useGetLessonStreamUrl = (slug: string, file = 'master.m3u8'): string =>
  buildApiUrl(`/lessons/${encodeURIComponent(slug)}/stream/${encodeURIComponent(file)}`);

export const useGetLessonVideoStatus = (): ApiOperation<[slug: string], LessonVideoStatusDto> =>
  useApiOperation((slug: string) =>
    requestJson<LessonVideoStatusDto>(`/lessons/${encodeURIComponent(slug)}/video/status`),
  );

export const usePostLessonVideo = (): ApiOperation<
  [lessonId: number, payload: FormData | File | Blob],
  UploadLessonVideoResultDto
> =>
  useApiOperation((lessonId: number, payload: FormData | File | Blob) =>
    requestJson<UploadLessonVideoResultDto>(`/lessons/${lessonId}/video`, {
      method: 'POST',
      body: toVideoFormData(payload),
    }),
  );

export const useDeleteLessonVideo = (): ApiOperation<[lessonId: number], undefined> =>
  useApiOperation((lessonId: number) =>
    requestJson<undefined>(`/lessons/${lessonId}/video`, {
      method: 'DELETE',
    }),
  );

export const usePostModuleLesson = (): ApiOperation<
  [moduleId: number, body: CreateLessonRequest],
  LessonDto
> =>
  useApiOperation((moduleId: number, body: CreateLessonRequest) =>
    requestJson<LessonDto>(`/modules/${moduleId}/lessons`, {
      method: 'POST',
      body,
    }),
  );

export const usePatchLesson = (): ApiOperation<
  [lessonId: number, body: UpdateLessonRequest],
  LessonDto
> =>
  useApiOperation((lessonId: number, body: UpdateLessonRequest) =>
    requestJson<LessonDto>(`/lessons/${lessonId}`, {
      method: 'PATCH',
      body,
    }),
  );

export const useDeleteLesson = (): ApiOperation<[lessonId: number], undefined> =>
  useApiOperation((lessonId: number) =>
    requestJson<undefined>(`/lessons/${lessonId}`, {
      method: 'DELETE',
    }),
  );

export const usePatchLessonsBulkPublish = (): ApiOperation<
  [body: BulkPublishLessonsRequest],
  BulkPublishLessonsResultDto
> =>
  useApiOperation((body: BulkPublishLessonsRequest) =>
    requestJson<BulkPublishLessonsResultDto>('/lessons/bulk-publish', {
      method: 'PATCH',
      body,
    }),
  );

export const usePatchModuleLessonsReorder = (): ApiOperation<
  [moduleId: number, body: ReorderLessonsRequest],
  ReorderLessonsResultDto
> =>
  useApiOperation((moduleId: number, body: ReorderLessonsRequest) =>
    requestJson<ReorderLessonsResultDto>(`/modules/${moduleId}/lessons/reorder`, {
      method: 'PATCH',
      body,
    }),
  );
