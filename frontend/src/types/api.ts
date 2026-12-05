export interface FieldErrorDetail {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface ApiErrorBody {
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
}

export interface ApiErrorPayload {
  readonly error: ApiErrorBody;
}

export interface ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
}

export const createApiClientError = (params: {
  readonly status: number;
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
}): ApiClientError => {
  const error = new Error(params.message) as ApiClientError & {
    status: number;
    code: string;
    details?: unknown;
  };
  error.name = 'ApiClientError';
  error.status = params.status;
  error.code = params.code;
  if (params.details !== undefined) {
    error.details = params.details;
  }
  return error;
};

export const isApiClientError = (value: unknown): value is ApiClientError =>
  value instanceof Error &&
  'status' in value &&
  typeof (value as { readonly status: unknown }).status === 'number' &&
  'code' in value &&
  typeof (value as { readonly code: unknown }).code === 'string';

export type UserRole = 'student' | 'admin';

export type JsonPrimitive = string | number | boolean | null;

export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type UserPreferences = Readonly<Record<string, JsonValue>>;

export interface PublicUserDto {
  readonly id: number;
  readonly email: string;
  readonly username: string;
  readonly profile_picture: string | null;
  readonly preferences: UserPreferences;
  readonly role: UserRole;
  readonly active: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface UserPlanDto {
  readonly id: number;
  readonly user_id: number;
  readonly plan_id: number;
  readonly plan_name: string;
  readonly payment_value: number;
  readonly created_at: string;
  readonly expires_at: string;
}

export interface UserWithActivePlanDto extends PublicUserDto {
  readonly active_plan: UserPlanDto | null;
}

export interface PaginatedUsersDto {
  readonly items: readonly PublicUserDto[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly total_pages: number;
}

export interface AuthResponseDto {
  readonly user: PublicUserDto;
  readonly access_token: string;
  readonly refresh_token: string;
}

export interface LogoutResponseDto {
  readonly ok: true;
}

export interface DeleteMeResponseDto {
  readonly deleted: true;
}

export interface PlanDto {
  readonly id: number;
  readonly name: string;
  readonly value: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PlanCourseSummaryDto {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly thumbnailUrl: string | null;
}

export interface PlanDetailsDto extends PlanDto {
  readonly courses: readonly PlanCourseSummaryDto[];
}

export interface CategoryDto {
  readonly id: number;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CategoriesListDto {
  readonly categories: readonly CategoryDto[];
}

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

export interface CourseDetailsDto extends CourseDto {
  readonly categories: readonly CourseCategorySummaryDto[];
  readonly modules: readonly PublicCourseModuleDto[];
}

export interface CoursesListDto {
  readonly courses: readonly CourseDto[];
}

export interface PublishCourseLessonsResultDto {
  readonly courseId: number;
  readonly published: boolean;
  readonly updatedCount: number;
}

export interface ModuleDto {
  readonly id: number;
  readonly courseId: number;
  readonly title: string;
  readonly order: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ModulesListDto {
  readonly modules: readonly ModuleDto[];
}

export interface ContentBlockDto {
  readonly title: string;
  readonly body: string;
  readonly cite?: string | null;
  readonly image?: string | null;
}

export type VideoStatus = 'pending' | 'processing' | 'ready' | 'failed' | null;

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

export interface LessonVideoStatusDto {
  readonly lessonId: number;
  readonly videoStatus: VideoStatus;
  readonly videoDuration: number | null;
}

export interface UploadLessonVideoResultDto {
  readonly lessonId: number;
  readonly videoStatus: 'pending';
}

export interface BulkPublishLessonsResultDto {
  readonly published: boolean;
  readonly updatedCount: number;
  readonly lessons: readonly LessonDto[];
}

export interface ReorderLessonsResultDto {
  readonly moduleId: number;
  readonly lessons: readonly LessonDto[];
}

export interface UserLessonProgressDto {
  readonly id: number;
  readonly userId: number;
  readonly lessonId: number;
  readonly watchedSeconds: number;
  readonly completed: boolean;
  readonly completedAt: string | null;
  readonly updatedAt: string;
}

export interface CourseProgressLessonDto {
  readonly lessonId: number;
  readonly title: string;
  readonly slug: string;
  readonly moduleId: number;
  readonly watchedSeconds: number;
  readonly completed: boolean;
  readonly completedAt: string | null;
}

export interface CourseProgressDto {
  readonly courseId: number;
  readonly totalPublishedLessons: number;
  readonly completedLessons: number;
  readonly completionPercentage: number;
  readonly lessons: readonly CourseProgressLessonDto[];
}

export interface RegisterRequest {
  readonly email: string;
  readonly username: string;
  readonly password: string;
}

export interface LoginRequest {
  readonly email: string;
  readonly password: string;
}

export interface RefreshRequest {
  readonly refresh_token?: string;
}

export interface LogoutRequest {
  readonly refresh_token?: string;
}

export interface UpdateMeRequest {
  readonly username?: string;
  readonly preferences?: UserPreferences;
  readonly profile_picture?: string | null;
  readonly password?: string;
  readonly current_password?: string;
}

export interface ListUsersQuery {
  readonly page?: number;
  readonly limit?: number;
  readonly role?: UserRole;
  readonly active?: boolean;
  readonly search?: string;
}

export interface AdminUpdateUserRequest {
  readonly role?: UserRole;
  readonly active?: boolean;
}

export interface AssignUserPlanRequest {
  readonly plan_id: number;
  readonly payment_value: number;
  readonly duration_days?: number;
  readonly expires_at?: string;
}

export interface CreatePlanRequest {
  readonly name: string;
  readonly value: number;
}

export interface UpdatePlanRequest {
  readonly name?: string;
  readonly value?: number;
}

export interface LinkPlanCoursesRequest {
  readonly course_ids: readonly number[];
}

export interface CreateCategoryRequest {
  readonly name: string;
}

export interface UpdateCategoryRequest {
  readonly name: string;
}

export interface ListCoursesQuery {
  readonly category_id?: number;
  readonly search?: string;
}

export interface CreateCourseRequest {
  readonly name: string;
  readonly slug?: string;
  readonly description: string;
  readonly thumbnail_url?: string | null;
  readonly category_ids?: readonly number[];
}

export interface UpdateCourseRequest {
  readonly name?: string;
  readonly slug?: string;
  readonly description?: string;
  readonly thumbnail_url?: string | null;
  readonly category_ids?: readonly number[];
}

export interface PublishCourseLessonsRequest {
  readonly published: boolean;
}

export interface CreateModuleRequest {
  readonly title: string;
  readonly order?: number;
}

export interface UpdateModuleRequest {
  readonly title: string;
}

export interface ReorderModulesRequest {
  readonly module_ids: readonly number[];
}

export interface CreateLessonRequest {
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly difficulty: string;
  readonly content_blocks?: readonly ContentBlockDto[];
  readonly reading_duration?: number;
  readonly is_free?: boolean;
  readonly published?: boolean;
  readonly order?: number;
}

export interface UpdateLessonRequest {
  readonly title?: string;
  readonly slug?: string;
  readonly description?: string;
  readonly difficulty?: string;
  readonly content_blocks?: readonly ContentBlockDto[];
  readonly reading_duration?: number;
  readonly is_free?: boolean;
  readonly published?: boolean;
  readonly module_id?: number;
}

export interface BulkPublishLessonsRequest {
  readonly lesson_ids: readonly number[];
  readonly published: boolean;
}

export interface ReorderLessonsRequest {
  readonly lesson_ids: readonly number[];
}

export interface UpdateWatchedSecondsRequest {
  readonly watched_seconds: number;
}

export interface UploadedImageDto {
  readonly url: string;
  readonly fileName: string;
}
