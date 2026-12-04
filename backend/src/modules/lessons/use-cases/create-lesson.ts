import { nowSaoPauloIso } from '../../../shared/time.js';
import type { CreateLessonInputDto, LessonDto } from '../dtos.js';
import type { LessonsUnitOfWork } from './types.js';

export interface CreateLessonDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly now?: () => string;
}

export type CreateLessonUseCase = (input: CreateLessonInputDto) => Promise<LessonDto>;

/**
 * Creates a new lesson inside an existing module, assigning default order when omitted
 * and failing with 404 if the module does not exist or 409 on duplicate slug.
 */
export const createCreateLessonUseCase =
  (deps: CreateLessonDeps): CreateLessonUseCase =>
  (input: CreateLessonInputDto): Promise<LessonDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): LessonDto =>
      repos.lessons.createLesson(input, nowIso),
    );
  };
