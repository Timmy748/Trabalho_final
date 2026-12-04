import { isMainThread, workerData } from 'node:worker_threads';
import { processHlsJob, type HlsWorkerPayload } from './hls-worker-runner.js';

const isValidPayload = (value: unknown): value is HlsWorkerPayload => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.lessonId === 'number' &&
    typeof candidate.tempFilePath === 'string' &&
    typeof candidate.outputDir === 'string' &&
    typeof candidate.dbPath === 'string' &&
    typeof candidate.ffmpegPath === 'string' &&
    typeof candidate.ffprobePath === 'string'
  );
};

if (!isMainThread) {
  if (!isValidPayload(workerData)) {
    throw new Error('Invalid HLS worker payload');
  }

  const payload = workerData;
  void processHlsJob(payload).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown HLS worker error';
    console.error(`[hls-worker] Failed to process lesson ${payload.lessonId}: ${message}`);
    process.exit(1);
  });
}
