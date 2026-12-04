import { access, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import ffmpeg from 'fluent-ffmpeg';

export interface TranscodeHlsInput {
  readonly inputPath: string;
  readonly outputDir: string;
}

export interface TranscodeHlsOutput {
  readonly masterPlaylistPath: string;
  readonly durationSeconds: number;
}

export interface VideoTranscoderConfig {
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
}

export interface VideoTranscoderAdapter {
  readonly transcodeToHls: (input: TranscodeHlsInput) => Promise<TranscodeHlsOutput>;
}

interface MediaProbeSummary {
  readonly hasVideo: boolean;
  readonly hasAudio: boolean;
  readonly formatDurationSeconds: number;
}

const HLS_MASTER_PLAYLIST = 'master.m3u8';
const HLS_PRIMARY_VARIANT_PLAYLIST = '720p.m3u8';

/**
 * Extracts total video duration in whole seconds by summing `#EXTINF:<seconds>`
 * directives from an HLS `.m3u8` variant playlist.
 */
export const parseHlsDurationSeconds = (m3u8Content: string): number => {
  const totalSeconds = m3u8Content.split(/\r?\n/).reduce<number>((acc, line) => {
    const match = /^#EXTINF:\s*([0-9]+(?:\.[0-9]+)?)/.exec(line.trim());
    if (match === null) {
      return acc;
    }
    const seconds = Number(match[1]);
    return Number.isFinite(seconds) && seconds >= 0 ? acc + seconds : acc;
  }, 0);

  return Math.round(totalSeconds);
};

const probeMedia = (
  inputPath: string,
  config: VideoTranscoderConfig,
): Promise<MediaProbeSummary> =>
  new Promise<MediaProbeSummary>((resolvePromise, rejectPromise) => {
    const command = ffmpeg(inputPath)
      .setFfmpegPath(config.ffmpegPath)
      .setFfprobePath(config.ffprobePath);

    command.ffprobe((error: unknown, data) => {
      if (error !== null && error !== undefined) {
        const message =
          error instanceof Error
            ? error.message
            : typeof error === 'string'
              ? error
              : 'Unknown ffprobe error';
        rejectPromise(new Error(`Failed to probe media "${inputPath}": ${message}`));
        return;
      }

      const streams = data.streams;
      const hasVideo = streams.some((stream) => stream.codec_type === 'video');
      const hasAudio = streams.some((stream) => stream.codec_type === 'audio');
      const rawDuration = data.format.duration;
      const formatDurationSeconds =
        typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0
          ? Math.round(rawDuration)
          : 0;

      resolvePromise({
        hasVideo,
        hasAudio,
        formatDurationSeconds,
      });
    });
  });

const runFfmpegHlsTranscode = (
  resolvedInputPath: string,
  resolvedOutputDir: string,
  hasAudio: boolean,
  config: VideoTranscoderConfig,
): Promise<void> =>
  new Promise<void>((resolvePromise, rejectPromise) => {
    const baseCommand = ffmpeg(resolvedInputPath, { cwd: resolvedOutputDir })
      .setFfmpegPath(config.ffmpegPath)
      .setFfprobePath(config.ffprobePath)
      .complexFilter(
        '[0:v]split=2[v720][v1080];[v720]scale=-2:720[v720out];[v1080]scale=-2:1080[v1080out]',
      );

    const mappedCommand = hasAudio
      ? baseCommand
          .outputOptions(
            '-map',
            '[v720out]',
            '-map',
            '0:a:0',
            '-map',
            '[v1080out]',
            '-map',
            '0:a:0',
            '-c:a',
            'aac',
            '-b:a:0',
            '128k',
            '-b:a:1',
            '192k',
            '-ac',
            '2',
            '-var_stream_map',
            'v:0,a:0,name:720p v:1,a:1,name:1080p',
          )
      : baseCommand.outputOptions(
          '-map',
          '[v720out]',
          '-map',
          '[v1080out]',
          '-var_stream_map',
          'v:0,name:720p v:1,name:1080p',
        );

    mappedCommand
      .outputOptions(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        '-g',
        '48',
        '-sc_threshold',
        '0',
        '-b:v:0',
        '2800k',
        '-maxrate:v:0',
        '2996k',
        '-bufsize:v:0',
        '4200k',
        '-b:v:1',
        '5000k',
        '-maxrate:v:1',
        '5350k',
        '-bufsize:v:1',
        '7500k',
        '-f',
        'hls',
        '-hls_time',
        '4',
        '-hls_playlist_type',
        'vod',
        '-hls_flags',
        'independent_segments',
        '-hls_segment_type',
        'mpegts',
        '-hls_segment_filename',
        '%v_%03d.ts',
        '-master_pl_name',
        HLS_MASTER_PLAYLIST,
      )
      .output('%v.m3u8')
      .on('error', (error: Error, _stdout: string | null, stderr: string | null) => {
        const stderrDetails = stderr !== null && stderr.trim() !== '' ? ` (${stderr.trim()})` : '';
        rejectPromise(new Error(`FFmpeg HLS transcoding failed: ${error.message}${stderrDetails}`));
      })
      .on('end', () => {
        resolvePromise();
      })
      .run();
  });

/**
 * Creates a functional VideoTranscoderAdapter backed by FFmpeg and FFprobe,
 * producing flat 720p + 1080p ABR HLS playlists and MPEG-TS segments.
 */
export const createVideoTranscoderAdapter = (
  config: VideoTranscoderConfig,
): VideoTranscoderAdapter =>
  Object.freeze({
    transcodeToHls: async (input: TranscodeHlsInput): Promise<TranscodeHlsOutput> => {
      const resolvedInputPath = resolve(input.inputPath);
      const resolvedOutputDir = resolve(input.outputDir);

      await access(resolvedInputPath);
      const probe = await probeMedia(resolvedInputPath, config);
      if (!probe.hasVideo) {
        throw new Error(`Input media "${resolvedInputPath}" does not contain a video stream`);
      }

      await mkdir(resolvedOutputDir, { recursive: true });
      await runFfmpegHlsTranscode(resolvedInputPath, resolvedOutputDir, probe.hasAudio, config);

      const masterPlaylistPath = join(resolvedOutputDir, HLS_MASTER_PLAYLIST);
      const variantPlaylistPath = join(resolvedOutputDir, HLS_PRIMARY_VARIANT_PLAYLIST);

      await access(masterPlaylistPath);
      const variantPlaylistContent = await readFile(variantPlaylistPath, 'utf8');
      const parsedDuration = parseHlsDurationSeconds(variantPlaylistContent);
      const durationSeconds = parsedDuration > 0 ? parsedDuration : probe.formatDurationSeconds;

      return Object.freeze({
        masterPlaylistPath,
        durationSeconds,
      });
    },
  });
