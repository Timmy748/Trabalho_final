export type {
  CourseProgressDto,
  CourseProgressLessonDto,
  GetCourseProgressInputDto,
  LessonCompletionInputDto,
  ProgressAuthState,
  ProgressAuthUser,
  UpdateLessonProgressInputDto,
  UserLessonProgressDto,
} from './dtos.js';
export {
  createProgressRepository,
  type LessonAccessInfo,
  type ProgressRepository,
} from './repository.js';
export { registerProgressRoutes, type ProgressRoutesDeps } from './routes.js';
export {
  courseIdParamSchema,
  courseProgressSlugParamSchema,
  lessonIdParamSchema,
  updateWatchedSecondsBodySchema,
} from './schemas.js';
export {
  createCompleteLessonUseCase,
  type CompleteLessonDeps,
  type CompleteLessonUseCase,
} from './use-cases/complete-lesson.js';
export {
  createGetCourseProgressUseCase,
  type GetCourseProgressDeps,
  type GetCourseProgressUseCase,
} from './use-cases/get-course-progress.js';
export type { ProgressUnitOfWork, ProgressUoWRepos } from './use-cases/types.js';
export {
  createUncompleteLessonUseCase,
  type UncompleteLessonDeps,
  type UncompleteLessonUseCase,
} from './use-cases/uncomplete-lesson.js';
export {
  createUpdateLessonProgressUseCase,
  type UpdateLessonProgressDeps,
  type UpdateLessonProgressUseCase,
} from './use-cases/update-lesson-progress.js';
