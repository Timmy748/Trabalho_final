import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import type { HlsWorkerPayload } from '../workers/hls-worker-runner.ts';

export interface HlsDispatcher {
  readonly dispatch: (job: HlsWorkerPayload) => Promise<void>;
}

export interface HlsDispatcherOptions {
  readonly workerScriptUrl?: URL | string;
  readonly onWorkerError?: (error: Error, job: HlsWorkerPayload) => void;
}

const resolveDefaultWorkerScriptUrl = (): URL => {
  const sourceTsUrl = new URL('../workers/hls-worker.ts', import.meta.url);
  const compiledJsUrl = new URL('../workers/hls-worker.js', import.meta.url);
  if (import.meta.url.endsWith('.ts') && existsSync(sourceTsUrl)) {
    return sourceTsUrl;
  }
  if (existsSync(compiledJsUrl)) {
    return compiledJsUrl;
  }
  if (existsSync(sourceTsUrl)) {
    return sourceTsUrl;
  }
  return compiledJsUrl;
};

/**
 * Creates a functional HLS background dispatcher backed by `node:worker_threads`.
 * Resolves once the worker thread has started (`online`) so HTTP upload handlers
 * can return without blocking on FFmpeg transcoding.
 */
export const createHlsDispatcher = (options?: HlsDispatcherOptions): HlsDispatcher => {
  const workerScriptUrl = options?.workerScriptUrl ?? resolveDefaultWorkerScriptUrl();

  return Object.freeze({
    dispatch: (job: HlsWorkerPayload): Promise<void> => {
      if (!existsSync(workerScriptUrl)) {
        return Promise.reject(
          new Error(`HLS worker script not found: ${String(workerScriptUrl)}`),
        );
      }

      return new Promise<void>((resolvePromise, rejectPromise) => {
        const worker = new Worker(workerScriptUrl, { workerData: job });

        const onStartupError = (error: Error): void => {
          worker.off('online', onOnline);
          worker.off('exit', onStartupExit);
          rejectPromise(error);
        };

        const onStartupExit = (code: number): void => {
          worker.off('online', onOnline);
          worker.off('error', onStartupError);
          if (code !== 0) {
            rejectPromise(new Error(`HLS worker exited before starting with code ${code}`));
            return;
          }
          resolvePromise();
        };

        const onOnline = (): void => {
          worker.off('error', onStartupError);
          worker.off('exit', onStartupExit);
          worker.on('error', (error: Error) => {
            if (options?.onWorkerError !== undefined) {
              options.onWorkerError(error, job);
            } else {
              console.error(
                `[hls-dispatcher] Unhandled worker error for lesson ${job.lessonId}: ${error.message}`,
              );
            }
          });
          resolvePromise();
        };

        worker.once('error', onStartupError);
        worker.once('exit', onStartupExit);
        worker.once('online', onOnline);
      });
    },
  });
};
