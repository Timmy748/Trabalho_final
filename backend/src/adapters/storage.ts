import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  copyFile,
  type FileHandle,
  mkdir,
  open,
  rename,
  rm,
  stat,
  unlink,
} from 'node:fs/promises';
import path from 'node:path';
import { type AppError, badRequestError, payloadTooLargeError } from '../shared/errors.ts';

export interface TempUploadResult {
  readonly filePath: string;
  readonly bytesWritten: number;
}

export interface LessonVideoFileStat {
  readonly fullPath: string;
  readonly size: number;
  readonly contentType: string;
}

export interface AssetFileStat {
  readonly fullPath: string;
  readonly size: number;
  readonly contentType: string;
}

export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

export interface StorageAdapter {
  readonly ensureDirectories: () => Promise<void>;
  readonly createTempUploadPath: (extension?: string) => Promise<string>;
  readonly saveTempStream: (
    source: NodeJS.ReadableStream,
    maxBytes: number,
    extension?: string,
  ) => Promise<TempUploadResult>;
  readonly saveAssetFromTemp: (tempPath: string, extension: string) => Promise<string>;
  readonly statAssetFile: (fileName: string) => Promise<AssetFileStat | null>;
  readonly openAssetReadStream: (fullPath: string) => NodeJS.ReadableStream;
  readonly getLessonVideoDir: (lessonId: number) => string;
  readonly ensureLessonVideoDir: (lessonId: number) => Promise<string>;
  readonly resolveSafeLessonVideoFile: (lessonId: number, fileName: string) => string;
  readonly statLessonVideoFile: (
    lessonId: number,
    fileName: string,
  ) => Promise<LessonVideoFileStat | null>;
  readonly openLessonVideoReadStream: (
    fullPath: string,
    range?: ByteRange,
  ) => NodeJS.ReadableStream;
  readonly deleteLessonVideos: (lessonId: number) => Promise<void>;
  readonly deleteFileIfExists: (filePath: string) => Promise<void>;
}

const VIDEO_MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.m4s': 'video/iso.segment',
});

const ASSET_MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
});

const DEFAULT_MIME_TYPE = 'application/octet-stream';

export const getVideoContentType = (fileName: string): string => {
  const ext = path.extname(fileName).toLowerCase();
  return VIDEO_MIME_TYPES[ext] ?? DEFAULT_MIME_TYPE;
};

export const getAssetContentType = (fileName: string): string => {
  const ext = path.extname(fileName).toLowerCase();
  return ASSET_MIME_TYPES[ext] ?? DEFAULT_MIME_TYPE;
};

const throwAppError = (appError: AppError): never => {
  const err: Error & AppError = Object.assign(new Error(appError.message), appError);
  Object.freeze(err);
  throw err;
};

const assertValidLessonId = (lessonId: number): number => {
  if (!Number.isInteger(lessonId) || lessonId <= 0) {
    return throwAppError(badRequestError('Lesson id must be a positive integer'));
  }
  return lessonId;
};

const hasControlChars = (value: string, index = 0): boolean => {
  if (index >= value.length) {
    return false;
  }
  const code = value.charCodeAt(index);
  if (code < 32 || code === 127) {
    return true;
  }
  return hasControlChars(value, index + 1);
};

const assertSafeFileName = (fileName: string): string => {
  if (
    fileName.length === 0 ||
    fileName.trim() !== fileName ||
    hasControlChars(fileName) ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.startsWith('.') ||
    fileName.includes('..') ||
    path.basename(fileName) !== fileName
  ) {
    return throwAppError(badRequestError('Invalid video file name'));
  }
  return fileName;
};

const isStrictlyInsideDir = (parentDir: string, targetPath: string): boolean => {
  const resolvedParent = path.resolve(parentDir);
  const resolvedTarget = path.resolve(targetPath);
  const relative = path.relative(resolvedParent, resolvedTarget);
  return (
    relative !== '' &&
    relative !== '.' &&
    !relative.startsWith('..') &&
    !path.isAbsolute(relative) &&
    resolvedTarget.startsWith(`${resolvedParent}${path.sep}`)
  );
};

const normalizeExtension = (extension?: string): string => {
  if (extension === undefined || extension === '') {
    return '';
  }
  const stripped = extension.startsWith('.') ? extension.slice(1) : extension;
  if (!/^[a-zA-Z0-9]+$/.test(stripped)) {
    return throwAppError(badRequestError('Invalid temporary upload file extension'));
  }
  return `.${stripped.toLowerCase()}`;
};

const normalizeAssetExtension = (extension: string): string => {
  const normalized = normalizeExtension(extension);
  if (normalized === '' || ASSET_MIME_TYPES[normalized] === undefined) {
    return throwAppError(badRequestError('Unsupported image asset file extension'));
  }
  return normalized;
};

const isErrnoCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { readonly code?: unknown }).code === code;

const toBuffer = (chunk: string | Buffer): Buffer =>
  Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');

const writeBufferFully = async (
  handle: FileHandle,
  buffer: Buffer,
  offset = 0,
): Promise<void> => {
  if (offset >= buffer.byteLength) {
    return;
  }
  const { bytesWritten } = await handle.write(buffer, offset, buffer.byteLength - offset);
  if (bytesWritten <= 0) {
    throw new Error('Failed to write bytes to temporary upload file');
  }
  await writeBufferFully(handle, buffer, offset + bytesWritten);
};

const pumpStreamChunks = async (
  iterator: AsyncIterator<string | Buffer>,
  handle: FileHandle,
  maxBytes: number,
  bytesSoFar: number,
  pendingStep?: Promise<IteratorResult<string | Buffer>>,
): Promise<number> => {
  const step = await (pendingStep ?? iterator.next());
  if (step.done) {
    return bytesSoFar;
  }
  const buffer = toBuffer(step.value);
  const nextTotal = bytesSoFar + buffer.byteLength;
  if (nextTotal > maxBytes) {
    return throwAppError(
      payloadTooLargeError(`Upload exceeds maximum allowed size of ${maxBytes} bytes`),
    );
  }
  await writeBufferFully(handle, buffer);
  return pumpStreamChunks(iterator, handle, maxBytes, nextTotal);
};

const deleteFileIfExistsImpl = async (filePath: string): Promise<void> => {
  if (filePath.trim() === '' || hasControlChars(filePath)) {
    throwAppError(badRequestError('Invalid file path'));
  }
  try {
    await unlink(filePath);
  } catch (error: unknown) {
    if (!isErrnoCode(error, 'ENOENT')) {
      throw error;
    }
  }
};

export const createStorageAdapter = (baseStoragePath: string): StorageAdapter => {
  if (baseStoragePath.trim() === '') {
    throw new Error('baseStoragePath must be a non-empty string');
  }

  const resolvedBasePath = path.resolve(baseStoragePath);
  const videosRootDir = path.join(resolvedBasePath, 'videos');
  const assetsDir = path.join(resolvedBasePath, 'assets');
  const tmpDir = path.join(resolvedBasePath, 'tmp');

  const ensureDirectories = async (): Promise<void> => {
    await Promise.all([
      mkdir(videosRootDir, { recursive: true }),
      mkdir(assetsDir, { recursive: true }),
      mkdir(tmpDir, { recursive: true }),
    ]);
  };

  const createTempUploadPath = async (extension?: string): Promise<string> => {
    const normalizedExt = normalizeExtension(extension);
    await mkdir(tmpDir, { recursive: true });
    const fileName = `upload-${randomUUID()}${normalizedExt}`;
    const candidate = path.resolve(tmpDir, fileName);
    if (!isStrictlyInsideDir(tmpDir, candidate)) {
      return throwAppError(badRequestError('Invalid temporary upload path'));
    }
    return candidate;
  };

  const saveTempStream = async (
    source: NodeJS.ReadableStream,
    maxBytes: number,
    extension?: string,
  ): Promise<TempUploadResult> => {
    if (!Number.isInteger(maxBytes) || maxBytes < 0) {
      return throwAppError(badRequestError('maxBytes must be a non-negative integer'));
    }

    const iterator = source[Symbol.asyncIterator]();
    const firstStep = iterator.next();
    void firstStep.catch(() => undefined);

    const filePath = await createTempUploadPath(extension).catch(async (error: unknown) => {
      if (iterator.return !== undefined) {
        await iterator.return().catch(() => undefined);
      }
      throw error;
    });

    const handle = await open(filePath, 'wx').catch(async (error: unknown) => {
      if (iterator.return !== undefined) {
        await iterator.return().catch(() => undefined);
      }
      await deleteFileIfExistsImpl(filePath).catch(() => undefined);
      throw error;
    });

    try {
      const bytesWritten = await pumpStreamChunks(iterator, handle, maxBytes, 0, firstStep);
      await handle.close();
      return Object.freeze({ filePath, bytesWritten });
    } catch (error: unknown) {
      if (iterator.return !== undefined) {
        await iterator.return().catch(() => undefined);
      }
      await handle.close().catch(() => undefined);
      await deleteFileIfExistsImpl(filePath).catch(() => undefined);
      throw error;
    }
  };

  const getLessonVideoDir = (lessonId: number): string => {
    const validLessonId = assertValidLessonId(lessonId);
    const dir = path.resolve(videosRootDir, String(validLessonId));
    if (!isStrictlyInsideDir(videosRootDir, dir)) {
      return throwAppError(badRequestError('Invalid lesson video directory'));
    }
    return dir;
  };

  const ensureLessonVideoDir = async (lessonId: number): Promise<string> => {
    const dir = getLessonVideoDir(lessonId);
    await mkdir(dir, { recursive: true });
    return dir;
  };

  const resolveSafeLessonVideoFile = (lessonId: number, fileName: string): string => {
    const lessonDir = getLessonVideoDir(lessonId);
    const safeFileName = assertSafeFileName(fileName);
    const resolvedFile = path.resolve(lessonDir, safeFileName);
    if (!isStrictlyInsideDir(lessonDir, resolvedFile)) {
      return throwAppError(badRequestError('Invalid video file path'));
    }
    return resolvedFile;
  };

  const statLessonVideoFile = async (
    lessonId: number,
    fileName: string,
  ): Promise<LessonVideoFileStat | null> => {
    const fullPath = resolveSafeLessonVideoFile(lessonId, fileName);
    try {
      const fileStat = await stat(fullPath);
      if (!fileStat.isFile()) {
        return null;
      }
      return Object.freeze({
        fullPath,
        size: fileStat.size,
        contentType: getVideoContentType(fileName),
      });
    } catch (error: unknown) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) {
        return null;
      }
      throw error;
    }
  };

  const openLessonVideoReadStream = (
    fullPath: string,
    range?: ByteRange,
  ): NodeJS.ReadableStream => {
    if (fullPath.trim() === '' || hasControlChars(fullPath)) {
      return throwAppError(badRequestError('Invalid video file path'));
    }
    const resolvedPath = path.resolve(fullPath);
    if (!isStrictlyInsideDir(videosRootDir, resolvedPath)) {
      return throwAppError(
        badRequestError('Video file path must be inside lesson videos directory'),
      );
    }
    if (range !== undefined) {
      if (
        !Number.isInteger(range.start) ||
        !Number.isInteger(range.end) ||
        range.start < 0 ||
        range.end < range.start
      ) {
        return throwAppError(badRequestError('Invalid byte range'));
      }
      return createReadStream(resolvedPath, { start: range.start, end: range.end });
    }
    return createReadStream(resolvedPath);
  };

  const deleteLessonVideos = async (lessonId: number): Promise<void> => {
    const lessonDir = getLessonVideoDir(lessonId);
    await rm(lessonDir, { recursive: true, force: true });
  };

  const saveAssetFromTemp = async (tempPath: string, extension: string): Promise<string> => {
    if (tempPath.trim() === '' || hasControlChars(tempPath)) {
      return throwAppError(badRequestError('Invalid temporary upload path'));
    }
    const resolvedTempPath = path.resolve(tempPath);
    const normalizedExt = normalizeAssetExtension(extension);
    await mkdir(assetsDir, { recursive: true });
    const fileName = `${randomUUID()}${normalizedExt}`;
    const destPath = path.resolve(assetsDir, fileName);
    if (!isStrictlyInsideDir(assetsDir, destPath)) {
      return throwAppError(badRequestError('Invalid asset file path'));
    }

    try {
      await rename(resolvedTempPath, destPath);
    } catch (error: unknown) {
      if (isErrnoCode(error, 'EXDEV')) {
        await copyFile(resolvedTempPath, destPath);
        await deleteFileIfExistsImpl(resolvedTempPath);
      } else {
        throw error;
      }
    }

    return fileName;
  };

  const statAssetFile = async (fileName: string): Promise<AssetFileStat | null> => {
    const safeFileName = assertSafeFileName(fileName);
    const fullPath = path.resolve(assetsDir, safeFileName);
    if (!isStrictlyInsideDir(assetsDir, fullPath)) {
      return throwAppError(badRequestError('Invalid asset file path'));
    }
    try {
      const fileStat = await stat(fullPath);
      if (!fileStat.isFile()) {
        return null;
      }
      return Object.freeze({
        fullPath,
        size: fileStat.size,
        contentType: getAssetContentType(safeFileName),
      });
    } catch (error: unknown) {
      if (isErrnoCode(error, 'ENOENT') || isErrnoCode(error, 'ENOTDIR')) {
        return null;
      }
      throw error;
    }
  };

  const openAssetReadStream = (fullPath: string): NodeJS.ReadableStream => {
    if (fullPath.trim() === '' || hasControlChars(fullPath)) {
      return throwAppError(badRequestError('Invalid asset file path'));
    }
    const resolvedPath = path.resolve(fullPath);
    if (!isStrictlyInsideDir(assetsDir, resolvedPath)) {
      return throwAppError(badRequestError('Asset file path must be inside assets directory'));
    }
    return createReadStream(resolvedPath);
  };

  return Object.freeze({
    ensureDirectories,
    createTempUploadPath,
    saveTempStream,
    saveAssetFromTemp,
    statAssetFile,
    openAssetReadStream,
    getLessonVideoDir,
    ensureLessonVideoDir,
    resolveSafeLessonVideoFile,
    statLessonVideoFile,
    openLessonVideoReadStream,
    deleteLessonVideos,
    deleteFileIfExists: deleteFileIfExistsImpl,
  });
};
