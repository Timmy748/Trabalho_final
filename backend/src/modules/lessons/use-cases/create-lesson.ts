import { nowSaoPauloIso } from '../../../shared/time.ts';
import type { CreateLessonInputDto, LessonDto } from '../dtos.ts';
import type { LessonsUnitOfWork } from './types.ts';

export interface CreateLessonDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly now?: () => string;
}

export type CreateLessonUseCase = (input: CreateLessonInputDto) => Promise<LessonDto>;

export const createCreateLessonUseCase =
  (deps: CreateLessonDeps): CreateLessonUseCase =>
  (input: CreateLessonInputDto): Promise<LessonDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    return deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): LessonDto =>
      repos.lessons.createLesson(input, nowIso),
    );
  };
