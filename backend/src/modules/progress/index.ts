export type {
  CourseProgressDto,
  CourseProgressLessonDto,
  GetCourseProgressInputDto,
  LessonCompletionInputDto,
  ProgressAuthState,
  ProgressAuthUser,
  UpdateLessonProgressInputDto,
  UserLessonProgressDto,
} from './dtos.ts';
export {
  createProgressRepository,
  type LessonAccessInfo,
  type ProgressRepository,
} from './repository.ts';
export { registerProgressRoutes, type ProgressRoutesDeps } from './routes.ts';
export {
  courseIdParamSchema,
  courseProgressSlugParamSchema,
  lessonIdParamSchema,
  updateWatchedSecondsBodySchema,
} from './schemas.ts';
export {
  createCompleteLessonUseCase,
  type CompleteLessonDeps,
  type CompleteLessonUseCase,
} from './use-cases/complete-lesson.ts';
export {
  createGetCourseProgressUseCase,
  type GetCourseProgressDeps,
  type GetCourseProgressUseCase,
} from './use-cases/get-course-progress.ts';
export type { ProgressUnitOfWork, ProgressUoWRepos } from './use-cases/types.ts';
export {
  createUncompleteLessonUseCase,
  type UncompleteLessonDeps,
  type UncompleteLessonUseCase,
} from './use-cases/uncomplete-lesson.ts';
export {
  createUpdateLessonProgressUseCase,
  type UpdateLessonProgressDeps,
  type UpdateLessonProgressUseCase,
} from './use-cases/update-lesson-progress.ts';
