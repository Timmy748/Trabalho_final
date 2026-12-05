export type CourseLessonVideoStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface CourseDto {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly thumbnailUrl: string | null;
  readonly categoryIds: readonly number[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CourseCategorySummaryDto {
  readonly id: number;
  readonly name: string;
}

export interface PublicCourseLessonDto {
  readonly id: number;
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly difficulty: string;
  readonly videoStatus: CourseLessonVideoStatus | null;
  readonly videoDuration: number | null;
  readonly readingDuration: number;
  readonly isFree: boolean;
  readonly published: boolean;
  readonly order: number;
}

export interface PublicCourseModuleDto {
  readonly id: number;
  readonly title: string;
  readonly order: number;
  readonly lessons: readonly PublicCourseLessonDto[];
}

export type CourseDetailsDto = CourseDto & {
  readonly categories: readonly CourseCategorySummaryDto[];
  readonly modules: readonly PublicCourseModuleDto[];
};

export interface CoursesListDto {
  readonly courses: readonly CourseDto[];
}

export interface ListCoursesInput {
  readonly categoryId?: number;
  readonly search?: string;
  readonly includeUnpublished?: boolean;
}

export interface GetCourseBySlugInput {
  readonly slug: string;
  readonly includeUnpublished?: boolean;
}

export interface CreateCourseInput {
  readonly name: string;
  readonly slug?: string;
  readonly description: string;
  readonly thumbnailUrl?: string | null;
  readonly categoryIds?: readonly number[];
}

export interface UpdateCourseInput {
  readonly courseId: number;
  readonly name?: string;
  readonly slug?: string;
  readonly description?: string;
  readonly thumbnailUrl?: string | null;
  readonly categoryIds?: readonly number[];
}

export interface PublishCourseLessonsInput {
  readonly courseId: number;
  readonly published: boolean;
}

export interface PublishCourseLessonsResultDto {
  readonly courseId: number;
  readonly published: boolean;
  readonly updatedCount: number;
}
