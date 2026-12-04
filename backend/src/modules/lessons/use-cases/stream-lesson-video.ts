import type { ByteRange, StorageAdapter } from '../../../adapters/storage.js';
import { badRequestError, conflictError, notFoundError } from '../../../shared/errors.js';
import { nowSaoPauloIso } from '../../../shared/time.js';
import type { StreamLessonVideoInputDto, StreamLessonVideoResultDto } from '../dtos.js';
import { resolveAccessibleLessonBySlug } from './lesson-access.js';
import type { LessonsUnitOfWork } from './types.js';

export interface StreamLessonVideoDeps {
  readonly withUoW: LessonsUnitOfWork;
  readonly storage: Pick<StorageAdapter, 'statLessonVideoFile'>;
  readonly now?: () => string;
}

export type StreamLessonVideoUseCase = (
  input: StreamLessonVideoInputDto,
) => Promise<StreamLessonVideoResultDto>;

type ParsedRangeOutcome =
  | { readonly kind: 'valid'; readonly range: ByteRange }
  | { readonly kind: 'unsatisfiable' };

const parseByteRange = (rangeHeader: string, totalSize: number): ParsedRangeOutcome => {
  const trimmed = rangeHeader.trim();
  const headerMatch = /^bytes=([^,]+)$/i.exec(trimmed);
  if (headerMatch === null) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Unsupported Range header format');
  }

  const spec = (headerMatch[1] ?? '').trim();
  const partsMatch = /^(\d*)-(\d*)$/.exec(spec);
  if (partsMatch === null) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Invalid Range header byte specification');
  }

  const startStr = partsMatch[1] ?? '';
  const endStr = partsMatch[2] ?? '';
  if (startStr === '' && endStr === '') {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Empty Range header byte specification');
  }

  if (totalSize <= 0) {
    return { kind: 'unsatisfiable' };
  }

  if (startStr === '') {
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: 'unsatisfiable' };
    }
    const start = Math.max(0, totalSize - suffixLength);
    const end = totalSize - 1;
    return { kind: 'valid', range: Object.freeze({ start, end }) };
  }

  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
    return { kind: 'unsatisfiable' };
  }

  if (endStr === '') {
    return { kind: 'valid', range: Object.freeze({ start, end: totalSize - 1 }) };
  }

  const rawEnd = Number(endStr);
  if (!Number.isSafeInteger(rawEnd) || rawEnd < start) {
    return { kind: 'unsatisfiable' };
  }

  const end = Math.min(rawEnd, totalSize - 1);
  return { kind: 'valid', range: Object.freeze({ start, end }) };
};

/**
 * Validates lesson access, checks that HLS transcoding is `ready`, stats the requested
 * HLS playlist/segment file safely (with path traversal protection), and computes either
 * a full `200` stream, a `206` byte-range stream, or a `416` unsatisfiable range result.
 */
export const createStreamLessonVideoUseCase =
  (deps: StreamLessonVideoDeps): StreamLessonVideoUseCase =>
  async (input: StreamLessonVideoInputDto): Promise<StreamLessonVideoResultDto> => {
    const nowFn = deps.now ?? nowSaoPauloIso;
    const nowIso = nowFn();

    const lesson = await deps.withUoW(
      { repos: { lessons: true }, mode: 'read' },
      (repos) =>
        resolveAccessibleLessonBySlug(repos.lessons, {
          slug: input.slug,
          auth: input.auth,
          nowIso,
        }),
    );

    if (lesson.videoStatus === null) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Video not found for lesson "${input.slug}"`);
    }

    if (lesson.videoStatus !== 'ready') {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw conflictError(
        `Video for lesson "${input.slug}" is not ready (status: ${lesson.videoStatus})`,
      );
    }

    const fileStat = await deps.storage.statLessonVideoFile(lesson.id, input.file);
    if (fileStat === null) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFoundError(`Video file "${input.file}" not found`);
    }

    if (input.rangeHeader === undefined || input.rangeHeader.trim() === '') {
      return Object.freeze({
        kind: 'full',
        fullPath: fileStat.fullPath,
        size: fileStat.size,
        contentType: fileStat.contentType,
      });
    }

    const parsed = parseByteRange(input.rangeHeader, fileStat.size);
    if (parsed.kind === 'unsatisfiable') {
      return Object.freeze({
        kind: 'unsatisfiable',
        size: fileStat.size,
      });
    }

    return Object.freeze({
      kind: 'partial',
      fullPath: fileStat.fullPath,
      size: fileStat.size,
      contentType: fileStat.contentType,
      range: parsed.range,
      contentLength: parsed.range.end - parsed.range.start + 1,
    });
  };
