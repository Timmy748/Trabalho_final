import type { ByteRange } from '../../adapters/storage.ts';

export interface ContentBlockDto {
  readonly title: string;
  readonly body: string;
  readonly cite?: string | null;
  readonly image?: string | null;
}

export type VideoStatus = 'pending' | 'processing' | 'ready' | 'failed' | null;

export interface LessonAuthUser {
  readonly userId: number;
  readonly role: string;
}

export interface LessonDto {
  readonly id: number;
  readonly moduleId: number;
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly difficulty: string;
  readonly videoStatus: VideoStatus;
  readonly videoDuration: number | null;
  readonly contentBlocks: readonly ContentBlockDto[];
  readonly readingDuration: number;
  readonly isFree: boolean;
  readonly published: boolean;
  readonly order: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LessonWithCourseDto extends LessonDto {
  readonly courseId: number;
}

export interface CreateLessonInputDto {
  readonly moduleId: number;
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly difficulty: string;
  readonly contentBlocks: readonly ContentBlockDto[];
  readonly readingDuration: number;
  readonly isFree: boolean;
  readonly published: boolean;
  readonly order?: number;
}

export interface UpdateLessonPatchDto {
  readonly title?: string;
  readonly slug?: string;
  readonly description?: string;
  readonly difficulty?: string;
  readonly contentBlocks?: readonly ContentBlockDto[];
  readonly readingDuration?: number;
  readonly isFree?: boolean;
  readonly published?: boolean;
  readonly moduleId?: number;
}

export interface UpdateLessonInputDto {
  readonly lessonId: number;
  readonly patch: UpdateLessonPatchDto;
}

export interface BulkPublishLessonsInputDto {
  readonly lessonIds: readonly number[];
  readonly published: boolean;
}

export interface BulkPublishLessonsResultDto {
  readonly published: boolean;
  readonly updatedCount: number;
  readonly lessons: readonly LessonDto[];
}

export interface ReorderLessonsInputDto {
  readonly moduleId: number;
  readonly lessonIds: readonly number[];
}

export interface ReorderLessonsResultDto {
  readonly moduleId: number;
  readonly lessons: readonly LessonDto[];
}

export interface GetLessonBySlugInputDto {
  readonly slug: string;
  readonly auth?: LessonAuthUser | undefined;
}

export interface StreamLessonVideoInputDto {
  readonly slug: string;
  readonly file: string;
  readonly rangeHeader?: string | undefined;
  readonly auth?: LessonAuthUser | undefined;
}

export interface FullStreamLessonVideoResultDto {
  readonly kind: 'full';
  readonly fullPath: string;
  readonly size: number;
  readonly contentType: string;
}

export interface PartialStreamLessonVideoResultDto {
  readonly kind: 'partial';
  readonly fullPath: string;
  readonly size: number;
  readonly contentType: string;
  readonly range: ByteRange;
  readonly contentLength: number;
}

export interface UnsatisfiableStreamLessonVideoResultDto {
  readonly kind: 'unsatisfiable';
  readonly size: number;
}

export type StreamLessonVideoResultDto =
  | FullStreamLessonVideoResultDto
  | PartialStreamLessonVideoResultDto
  | UnsatisfiableStreamLessonVideoResultDto;

export interface UploadLessonVideoInputDto {
  readonly lessonId: number;
  readonly tempFilePath: string;
}

export interface UploadLessonVideoResultDto {
  readonly lessonId: number;
  readonly videoStatus: 'pending';
}

export interface LessonVideoStatusDto {
  readonly lessonId: number;
  readonly videoStatus: VideoStatus;
  readonly videoDuration: number | null;
}
