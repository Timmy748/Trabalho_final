import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { allMigrations } from '../migrations/index.ts';
import { createHlsDispatcher } from '../src/adapters/hls-dispatcher.ts';
import {
  createVideoTranscoderAdapter,
  parseHlsDurationSeconds,
  type TranscodeHlsOutput,
} from '../src/adapters/video-transcoder.ts';
import { openDatabase } from '../src/infra/db/connection.ts';
import { runMigrations } from '../src/infra/db/migrator.ts';
import { nowSaoPauloIso } from '../src/shared/time.ts';
import { processHlsJob } from '../src/workers/hls-worker-runner.ts';

const execFileAsync = promisify(execFile);

const FFMPEG_PATH = process.env.FFMPEG_PATH ?? '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH ?? '/usr/bin/ffprobe';

interface LessonVideoState {
  readonly videoStatus: string | null;
  readonly videoDuration: number | null;
  readonly updatedAt: string;
}

const generateSyntheticVideo = async (
  outputPath: string,
  options?: { readonly withAudio?: boolean },
): Promise<void> => {
  const withAudio = options?.withAudio ?? false;
  const args: readonly string[] = withAudio
    ? [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=2:size=640x360:rate=24',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        outputPath,
      ]
    : [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=2:size=640x360:rate=24',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        outputPath,
      ];

  await execFileAsync(FFMPEG_PATH, [...args]);
};

const setupLessonDatabase = (dbPath: string, initialVideoStatus: string | null = 'pending'): number => {
  const db = openDatabase(dbPath);
  try {
    runMigrations(db, allMigrations);
    const now = nowSaoPauloIso();

    const courseRes = db
      .prepare(
        'INSERT INTO courses (name, slug, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run('TypeScript Course', 'typescript-course', 'Course description', now, now);
    const courseId = Number(courseRes.lastInsertRowid);

    const moduleRes = db
      .prepare(
        'INSERT INTO modules (course_id, title, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(courseId, 'Module 1', 1, now, now);
    const moduleId = Number(moduleRes.lastInsertRowid);

    const lessonRes = db
      .prepare(
        `INSERT INTO lessons (
          module_id, title, slug, description, difficulty, video_status, "order", created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        moduleId,
        'Lesson 1',
        'lesson-1',
        'Lesson description',
        'beginner',
        initialVideoStatus,
        1,
        now,
        now,
      );

    return Number(lessonRes.lastInsertRowid);
  } finally {
    db.close();
  }
};

const readLessonVideoState = (dbPath: string, lessonId: number): LessonVideoState => {
  const db = openDatabase(dbPath);
  try {
    const row = db
      .prepare('SELECT video_status, video_duration, updated_at FROM lessons WHERE id = ?')
      .get(lessonId);
    assert.ok(row !== undefined, `Expected lesson ${lessonId} to exist`);
    return {
      videoStatus: row.video_status === null ? null : String(row.video_status),
      videoDuration: row.video_duration === null ? null : Number(row.video_duration),
      updatedAt: String(row.updated_at),
    };
  } finally {
    db.close();
  }
};

const waitForLessonTerminalStatus = async (
  dbPath: string,
  lessonId: number,
  timeoutMs = 20_000,
): Promise<LessonVideoState> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = readLessonVideoState(dbPath, lessonId);
    if (state.videoStatus === 'ready' || state.videoStatus === 'failed') {
      return state;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });
  }
  throw new Error(`Timed out waiting for lesson ${lessonId} HLS job completion`);
};

describe('parseHlsDurationSeconds', () => {
  it('sums #EXTINF directives and rounds to nearest integer second', () => {
    const playlist = [
      '#EXTM3U',
      '#EXT-X-VERSION:6',
      '#EXT-X-TARGETDURATION:4',
      '#EXTINF:4.000000,',
      '720p_000.ts',
      '#EXTINF:4.125000,segment title',
      '720p_001.ts',
      '#EXTINF:2.300000,',
      '720p_002.ts',
      '#EXT-X-ENDLIST',
    ].join('\n');

    assert.equal(parseHlsDurationSeconds(playlist), 10);
  });

  it('handles CRLF line endings, integer durations, rounding up, and empty manifests', () => {
    const roundingUp = '#EXTM3U\r\n#EXTINF:1.6,\r\na.ts\r\n#EXTINF:1.6,\r\nb.ts\r\n';
    assert.equal(parseHlsDurationSeconds(roundingUp), 3);

    const integerDurations = '#EXTM3U\n#EXTINF:5,\na.ts\n#EXTINF:7,\nb.ts\n';
    assert.equal(parseHlsDurationSeconds(integerDurations), 12);

    assert.equal(parseHlsDurationSeconds('#EXTM3U\n#EXT-X-ENDLIST\n'), 0);
    assert.equal(parseHlsDurationSeconds(''), 0);
  });
});

describe('VideoTranscoderAdapter', () => {
  it('transcodes a silent synthetic video into flat 720p and 1080p ABR HLS files', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-hls-silent-'));
    const inputPath = join(tempDir, 'input.mp4');
    const outputDir = join(tempDir, 'hls-out');

    try {
      await generateSyntheticVideo(inputPath, { withAudio: false });

      const transcoder = createVideoTranscoderAdapter({
        ffmpegPath: FFMPEG_PATH,
        ffprobePath: FFPROBE_PATH,
      });

      const result = await transcoder.transcodeToHls({ inputPath, outputDir });

      assert.equal(result.masterPlaylistPath, join(outputDir, 'master.m3u8'));
      assert.ok(result.durationSeconds >= 1, `Expected durationSeconds >= 1, got ${result.durationSeconds}`);

      const entries = readdirSync(outputDir, { withFileTypes: true });
      const directories = entries.filter((entry) => entry.isDirectory());
      assert.equal(directories.length, 0, 'Expected flat outputDir with no subdirectories');

      const fileNames = entries.map((entry) => entry.name);
      assert.ok(fileNames.includes('master.m3u8'));
      assert.ok(fileNames.includes('720p.m3u8'));
      assert.ok(fileNames.includes('1080p.m3u8'));
      assert.ok(fileNames.some((name) => /^720p_\d{3}\.ts$/.test(name)));
      assert.ok(fileNames.some((name) => /^1080p_\d{3}\.ts$/.test(name)));

      const masterContent = readFileSync(join(outputDir, 'master.m3u8'), 'utf8');
      assert.match(masterContent, /(^|\n)720p\.m3u8(\r?\n|$)/);
      assert.match(masterContent, /(^|\n)1080p\.m3u8(\r?\n|$)/);
      assert.match(masterContent, /RESOLUTION=1280x720/);
      assert.match(masterContent, /RESOLUTION=1920x1080/);

      const playlist720 = readFileSync(join(outputDir, '720p.m3u8'), 'utf8');
      const playlist1080 = readFileSync(join(outputDir, '1080p.m3u8'), 'utf8');
      assert.match(playlist720, /720p_000\.ts/);
      assert.match(playlist1080, /1080p_000\.ts/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('transcodes a synthetic video with audio into flat 720p and 1080p ABR HLS files', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-hls-audio-'));
    const inputPath = join(tempDir, 'input-audio.mp4');
    const outputDir = join(tempDir, 'hls-out');

    try {
      await generateSyntheticVideo(inputPath, { withAudio: true });

      const transcoder = createVideoTranscoderAdapter({
        ffmpegPath: FFMPEG_PATH,
        ffprobePath: FFPROBE_PATH,
      });

      const result = await transcoder.transcodeToHls({ inputPath, outputDir });
      assert.ok(result.durationSeconds >= 1);

      const masterContent = readFileSync(result.masterPlaylistPath, 'utf8');
      assert.match(masterContent, /720p\.m3u8/);
      assert.match(masterContent, /1080p\.m3u8/);
      assert.match(masterContent, /mp4a\.40\.2/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects cleanly when input video does not exist', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-hls-missing-'));
    try {
      const transcoder = createVideoTranscoderAdapter({
        ffmpegPath: FFMPEG_PATH,
        ffprobePath: FFPROBE_PATH,
      });

      await assert.rejects(() =>
        transcoder.transcodeToHls({
          inputPath: join(tempDir, 'nonexistent.mp4'),
          outputDir: join(tempDir, 'out'),
        }),
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('processHlsJob & HlsDispatcher', () => {
  it('transitions lesson video_status pending -> processing -> ready with video_duration and deletes temp file', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-hls-job-ok-'));
    const dbPath = join(tempDir, 'db.sqlite');
    const tempFilePath = join(tempDir, 'upload.mp4');
    const outputDir = join(tempDir, 'videos', '1');

    try {
      const lessonId = setupLessonDatabase(dbPath, 'pending');
      await generateSyntheticVideo(tempFilePath, { withAudio: false });

      let observedMidStatus: string | null = null;
      const realTranscoder = createVideoTranscoderAdapter({
        ffmpegPath: FFMPEG_PATH,
        ffprobePath: FFPROBE_PATH,
      });

      await processHlsJob(
        {
          lessonId,
          tempFilePath,
          outputDir,
          dbPath,
          ffmpegPath: FFMPEG_PATH,
          ffprobePath: FFPROBE_PATH,
        },
        {
          createTranscoder: () => ({
            transcodeToHls: async (input): Promise<TranscodeHlsOutput> => {
              const midState = readLessonVideoState(dbPath, lessonId);
              observedMidStatus = midState.videoStatus;
              return realTranscoder.transcodeToHls(input);
            },
          }),
        },
      );

      assert.equal(observedMidStatus, 'processing');

      const finalState = readLessonVideoState(dbPath, lessonId);
      assert.equal(finalState.videoStatus, 'ready');
      assert.ok(finalState.videoDuration !== null && finalState.videoDuration >= 1);
      assert.equal(existsSync(tempFilePath), false, 'Temp upload file must be deleted');
      assert.equal(existsSync(join(outputDir, 'master.m3u8')), true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('marks lesson video_status as failed, cleans partial outputDir, and removes temp file on error', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-hls-job-fail-'));
    const dbPath = join(tempDir, 'db.sqlite');
    const tempFilePath = join(tempDir, 'upload-bad.mp4');
    const outputDir = join(tempDir, 'videos', '1');

    try {
      const lessonId = setupLessonDatabase(dbPath, 'pending');
      writeFileSync(tempFilePath, 'not-a-valid-video');

      await assert.rejects(
        () =>
          processHlsJob({
            lessonId,
            tempFilePath,
            outputDir,
            dbPath,
            ffmpegPath: FFMPEG_PATH,
            ffprobePath: FFPROBE_PATH,
          }),
        /Failed to probe media|FFmpeg HLS transcoding failed|Invalid data/,
      );

      const finalState = readLessonVideoState(dbPath, lessonId);
      assert.equal(finalState.videoStatus, 'failed');
      assert.equal(finalState.videoDuration, null);
      assert.equal(existsSync(tempFilePath), false, 'Temp upload file must be deleted on error');
      assert.equal(existsSync(outputDir), false, 'Partial outputDir must be cleaned on error');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('dispatches background worker via node:worker_threads and completes transcode in SQLite', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'courses-hls-worker-'));
    const dbPath = join(tempDir, 'db.sqlite');
    const tempFilePath = join(tempDir, 'worker-upload.mp4');
    const outputDir = join(tempDir, 'videos', 'lesson');

    try {
      const lessonId = setupLessonDatabase(dbPath, 'pending');
      await generateSyntheticVideo(tempFilePath, { withAudio: false });

      const dispatcher = createHlsDispatcher();
      await dispatcher.dispatch({
        lessonId,
        tempFilePath,
        outputDir,
        dbPath,
        ffmpegPath: FFMPEG_PATH,
        ffprobePath: FFPROBE_PATH,
      });

      const finalState = await waitForLessonTerminalStatus(dbPath, lessonId);
      assert.equal(finalState.videoStatus, 'ready');
      assert.ok(finalState.videoDuration !== null && finalState.videoDuration >= 1);
      assert.equal(existsSync(tempFilePath), false);
      assert.equal(existsSync(join(outputDir, 'master.m3u8')), true);
      assert.equal(existsSync(join(outputDir, '720p.m3u8')), true);
      assert.equal(existsSync(join(outputDir, '1080p.m3u8')), true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects dispatch when worker script does not exist', async () => {
    const dispatcher = createHlsDispatcher({
      workerScriptUrl: new URL('./does-not-exist-worker.js', import.meta.url),
    });

    await assert.rejects(() =>
      dispatcher.dispatch({
        lessonId: 1,
        tempFilePath: '/tmp/nonexistent.mp4',
        outputDir: '/tmp/out',
        dbPath: '/tmp/db.sqlite',
        ffmpegPath: FFMPEG_PATH,
        ffprobePath: FFPROBE_PATH,
      }),
    );
  });
});
