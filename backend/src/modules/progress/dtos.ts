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

export interface ProgressAuthUser {
  readonly userId: number;
  readonly role: string;
}

export interface ProgressAuthState {
  readonly auth: ProgressAuthUser;
}

export interface GetCourseProgressInputDto {
  readonly userId: number;
  readonly courseRef: string | number;
}

export interface UpdateLessonProgressInputDto {
  readonly userId: number;
  readonly role: string;
  readonly lessonId: number;
  readonly watchedSeconds: number;
}

export interface LessonCompletionInputDto {
  readonly userId: number;
  readonly role: string;
  readonly lessonId: number;
}
