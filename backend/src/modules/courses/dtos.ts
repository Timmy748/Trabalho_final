export type CourseLessonVideoStatus = 'pending' | 'processing' | 'ready' | 'failed';

/**
 * Immutable representation of a course with its linked category IDs.
 */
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

/**
 * Immutable summary of a category linked to a course.
 */
export interface CourseCategorySummaryDto {
  readonly id: number;
  readonly name: string;
}

/**
 * Immutable representation of a lesson inside a course's module listing.
 */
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

/**
 * Immutable representation of a module and its lessons in course details.
 */
export interface PublicCourseModuleDto {
  readonly id: number;
  readonly title: string;
  readonly order: number;
  readonly lessons: readonly PublicCourseLessonDto[];
}

/**
 * Immutable detailed course DTO including linked categories and ordered modules/lessons.
 */
export type CourseDetailsDto = CourseDto & {
  readonly categories: readonly CourseCategorySummaryDto[];
  readonly modules: readonly PublicCourseModuleDto[];
};

/**
 * Immutable response envelope for listing published courses.
 */
export interface CoursesListDto {
  readonly courses: readonly CourseDto[];
}

/**
 * Input DTO for querying published courses.
 */
export interface ListCoursesInput {
  readonly categoryId?: number;
  readonly search?: string;
}

/**
 * Input DTO for retrieving course details by slug.
 */
export interface GetCourseBySlugInput {
  readonly slug: string;
  readonly includeUnpublished?: boolean;
}

/**
 * Input DTO for creating a new course.
 */
export interface CreateCourseInput {
  readonly name: string;
  readonly slug?: string;
  readonly description: string;
  readonly thumbnailUrl?: string | null;
  readonly categoryIds?: readonly number[];
}

/**
 * Input DTO for partially updating an existing course.
 */
export interface UpdateCourseInput {
  readonly courseId: number;
  readonly name?: string;
  readonly slug?: string;
  readonly description?: string;
  readonly thumbnailUrl?: string | null;
  readonly categoryIds?: readonly number[];
}

/**
 * Input DTO for batch publishing/unpublishing all lessons of a course.
 */
export interface PublishCourseLessonsInput {
  readonly courseId: number;
  readonly published: boolean;
}

/**
 * Result DTO for batch publishing/unpublishing all lessons of a course.
 */
export interface PublishCourseLessonsResultDto {
  readonly courseId: number;
  readonly published: boolean;
  readonly updatedCount: number;
}
