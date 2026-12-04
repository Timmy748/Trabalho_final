import type { HlsDispatcher } from '../../../adapters/hls-dispatcher.js';
import type { StorageAdapter } from '../../../adapters/storage.js';
import { conflictError, notFoundError } from '../../../shared/errors.js';
import { nowSaoPauloIso } from '../../../shared/time.js';
import type { UploadLessonVideoInputDto, UploadLessonVideoResultDto } from '../dtos.js';
import type { LessonsUnitOfWork } from './types.js';

export interface UploadLessonVideoDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly storage: Pick<
    StorageAdapter,
    'deleteLessonVideos' | 'ensureLessonVideoDir' | 'deleteFileIfExists'
  >;
  readonly hlsDispatcher: HlsDispatcher;
  readonly dbPath: string;
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
  readonly now?: () => string;
}

export type UploadLessonVideoUseCase = (
  input: UploadLessonVideoInputDto,
) => Promise<UploadLessonVideoResultDto>;

/**
 * Validates lesson eligibility for video upload (404 if missing, 409 if already processing),
 * resets any previous HLS assets, sets `video_status = 'pending'`, and dispatches the
 * background FFmpeg worker. Cleans up the temporary upload file on any rejection/failure.
 */
export const createUploadLessonVideoUseCase =
  (deps: UploadLessonVideoDeps): UploadLessonVideoUseCase =>
  async (input: UploadLessonVideoInputDto): Promise<UploadLessonVideoResultDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;

    try {
      await deps.withUoW({ repos: { lessons: true }, mode: 'read' }, (repos): void => {
        const existing = repos.lessons.findById(input.lessonId);
        if (existing === null) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError(`Lesson ${input.lessonId} not found`);
        }
        if (existing.videoStatus === 'processing') {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw conflictError(`Lesson ${input.lessonId} video is already processing`);
        }
      });

      await deps.storage.deleteLessonVideos(input.lessonId);
      const lessonVideoDir = await deps.storage.ensureLessonVideoDir(input.lessonId);

      await deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): void => {
        const existing = repos.lessons.findById(input.lessonId);
        if (existing === null) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw notFoundError(`Lesson ${input.lessonId} not found`);
        }
        if (existing.videoStatus === 'processing') {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw conflictError(`Lesson ${input.lessonId} video is already processing`);
        }
        repos.lessons.setVideoPending(input.lessonId, nowFn());
      });

      try {
        await deps.hlsDispatcher.dispatch({
          lessonId: input.lessonId,
          tempFilePath: input.tempFilePath,
          outputDir: lessonVideoDir,
          dbPath: deps.dbPath,
          ffmpegPath: deps.ffmpegPath,
          ffprobePath: deps.ffprobePath,
        });
      } catch (dispatchError: unknown) {
        await deps.withUoW({ repos: { lessons: true }, mode: 'immediate' }, (repos): void => {
          repos.lessons.setVideoFailed(input.lessonId, nowFn());
        }).catch((): void => undefined);
        throw dispatchError;
      }

      return Object.freeze({
        lessonId: input.lessonId,
        videoStatus: 'pending',
      });
    } catch (error: unknown) {
      await deps.storage.deleteFileIfExists(input.tempFilePath).catch((): void => undefined);
      throw error;
    }
  };
