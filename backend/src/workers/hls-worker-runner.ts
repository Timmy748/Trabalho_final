import { rm } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import {
  createVideoTranscoderAdapter,
  type VideoTranscoderAdapter,
  type VideoTranscoderConfig,
} from '../adapters/video-transcoder.ts';
import { openDatabase } from '../infra/db/connection.ts';
import { nowSaoPauloIso } from '../shared/time.ts';

export interface HlsWorkerPayload {
  readonly lessonId: number;
  readonly tempFilePath: string;
  readonly outputDir: string;
  readonly dbPath: string;
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
}

export interface HlsWorkerDeps {
  readonly createTranscoder?: (config: VideoTranscoderConfig) => VideoTranscoderAdapter;
  readonly openDb?: (dbPath: string) => DatabaseSync;
  readonly nowIso?: () => string;
}

const markLessonProcessing = (
  openDb: (dbPath: string) => DatabaseSync,
  dbPath: string,
  lessonId: number,
  updatedAt: string,
): void => {
  const db = openDb(dbPath);
  try {
    const result = db
      .prepare("UPDATE lessons SET video_status = 'processing', updated_at = ? WHERE id = ?")
      .run(updatedAt, lessonId);
    if (Number(result.changes) === 0) {
      throw new Error(`Lesson ${lessonId} not found for HLS transcoding`);
    }
  } finally {
    db.close();
  }
};

const markLessonReady = (
  openDb: (dbPath: string) => DatabaseSync,
  dbPath: string,
  lessonId: number,
  durationSeconds: number,
  updatedAt: string,
): void => {
  const db = openDb(dbPath);
  try {
    db.prepare(
      "UPDATE lessons SET video_status = 'ready', video_duration = ?, updated_at = ? WHERE id = ?",
    ).run(durationSeconds, updatedAt, lessonId);
  } finally {
    db.close();
  }
};

const markLessonFailed = (
  openDb: (dbPath: string) => DatabaseSync,
  dbPath: string,
  lessonId: number,
  updatedAt: string,
): void => {
  const db = openDb(dbPath);
  try {
    db.prepare("UPDATE lessons SET video_status = 'failed', updated_at = ? WHERE id = ?").run(
      updatedAt,
      lessonId,
    );
  } finally {
    db.close();
  }
};

/**
 * Pure testable handler for a single HLS background transcoding job.
 * Opens and closes SQLite around state transitions so the database is never
 * held locked during long-running FFmpeg execution, and always removes the
 * temporary raw upload file in `finally`.
 */
export const processHlsJob = async (
  payload: HlsWorkerPayload,
  deps?: HlsWorkerDeps,
): Promise<void> => {
  const createTranscoder = deps?.createTranscoder ?? createVideoTranscoderAdapter;
  const openDb = deps?.openDb ?? openDatabase;
  const nowIso = deps?.nowIso ?? nowSaoPauloIso;

  try {
    markLessonProcessing(openDb, payload.dbPath, payload.lessonId, nowIso());

    const transcoder = createTranscoder({
      ffmpegPath: payload.ffmpegPath,
      ffprobePath: payload.ffprobePath,
    });

    const result = await transcoder.transcodeToHls({
      inputPath: payload.tempFilePath,
      outputDir: payload.outputDir,
    });

    await rm(payload.tempFilePath, { force: true });

    markLessonReady(
      openDb,
      payload.dbPath,
      payload.lessonId,
      result.durationSeconds,
      nowIso(),
    );
  } catch (error: unknown) {
    try {
      markLessonFailed(openDb, payload.dbPath, payload.lessonId, nowIso());
    } catch {
      // Preserve the primary transcode/processing error if marking failed also throws
    }
    await rm(payload.outputDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  } finally {
    await rm(payload.tempFilePath, { force: true });
  }
};
