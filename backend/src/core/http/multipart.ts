import { mkdir, open, unlink, type FileHandle } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { dirname } from 'node:path';
import { badRequestError, payloadTooLargeError } from '../../shared/errors.js';

export interface MultipartFileInfo {
  readonly fieldName: string;
  readonly filename: string;
  readonly contentType: string;
  readonly bytesWritten: number;
  readonly tempFilePath: string;
}

export interface MultipartUploadResult {
  readonly fields: Readonly<Record<string, string>>;
  readonly file: MultipartFileInfo;
}

export interface MultipartUploadOptions {
  readonly maxBytes: number;
  readonly tempFilePath: string;
  readonly fieldName?: string;
}

type ParserPhase = 'preamble' | 'part-headers' | 'field-body' | 'file-body' | 'skip-body' | 'done';

interface ActiveFieldState {
  readonly fieldName: string;
  readonly chunks: readonly Buffer[];
  readonly bytes: number;
}

interface ActiveFileState {
  readonly fieldName: string;
  readonly filename: string;
  readonly contentType: string;
  readonly bytesWritten: number;
}

interface MultipartParserState {
  readonly phase: ParserPhase;
  readonly buffer: Buffer;
  readonly totalBytes: number;
  readonly preambleBytes: number;
  readonly fields: Readonly<Record<string, string>>;
  readonly activeField?: ActiveFieldState;
  readonly activeFile?: ActiveFileState;
  readonly file?: MultipartFileInfo;
}

interface BoundaryConfig {
  readonly firstBoundary: Buffer;
  readonly partBoundary: Buffer;
}

interface ParsedPartHeaders {
  readonly fieldName: string;
  readonly filename?: string;
  readonly contentType: string;
}

const HEADER_END = Buffer.from('\r\n\r\n');
const MAX_PREAMBLE_BYTES = 64 * 1024;
const MAX_PART_HEADER_BYTES = 16 * 1024;
const MAX_FIELD_BYTES = 1024 * 1024;

const CR = 0x0d;
const LF = 0x0a;
const HYPHEN = 0x2d;

const extractBoundary = (contentTypeHeader: string | undefined): string => {
  if (contentTypeHeader === undefined) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Missing Content-Type header');
  }

  const lower = contentTypeHeader.toLowerCase();
  if (!lower.startsWith('multipart/form-data')) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Expected multipart/form-data Content-Type');
  }

  const match = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentTypeHeader);
  const boundary = match?.[1] ?? match?.[2] ?? '';
  if (boundary.length === 0) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Missing multipart boundary in Content-Type');
  }
  return boundary;
};

const parseContentLength = (header: string | undefined): number | undefined => {
  if (header === undefined || header.trim() === '') {
    return undefined;
  }
  const parsed = Number(header);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return undefined;
  }
  return parsed;
};

const sanitizeFilename = (rawFilename: string): string => {
  const segments = rawFilename.split(/[/\\]/);
  return segments[segments.length - 1] ?? '';
};

const parsePartHeaders = (rawHeaders: string): ParsedPartHeaders => {
  const lines = rawHeaders.split('\r\n');
  const headerEntries = lines
    .map((line: string): readonly [string, string] | undefined => {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) {
        return undefined;
      }
      return [line.slice(0, colonIdx).trim().toLowerCase(), line.slice(colonIdx + 1).trim()];
    })
    .filter(
      (entry: readonly [string, string] | undefined): entry is readonly [string, string] =>
        entry !== undefined,
    );

  const headerMap = new Map<string, string>(headerEntries);
  const disposition = headerMap.get('content-disposition');
  if (!disposition?.toLowerCase().includes('form-data')) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Multipart part missing valid Content-Disposition header');
  }

  const nameMatch = /;\s*name=(?:"([^"]*)"|([^;\s]*))/i.exec(disposition);
  const fieldName = nameMatch?.[1] ?? nameMatch?.[2];
  if (fieldName === undefined || fieldName.length === 0) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw badRequestError('Multipart part missing field name');
  }

  const filenameMatch = /;\s*filename=(?:"([^"]*)"|([^;\s]*))/i.exec(disposition);
  const rawFilename = filenameMatch?.[1] ?? filenameMatch?.[2];
  const contentType = headerMap.get('content-type') ?? 'application/octet-stream';

  return Object.freeze({
    fieldName,
    contentType,
    ...(rawFilename !== undefined ? { filename: rawFilename } : {}),
  });
};

const writeAllToFile = async (
  fileHandle: FileHandle,
  chunk: Buffer,
  offset = 0,
): Promise<void> => {
  if (offset >= chunk.length) {
    return;
  }
  const { bytesWritten } = await fileHandle.write(chunk, offset, chunk.length - offset);
  if (bytesWritten <= 0) {
    throw new Error('Failed to write bytes to temporary upload file');
  }
  await writeAllToFile(fileHandle, chunk, offset + bytesWritten);
};

const isBoundaryTerminator = (buf: Buffer, offset: number): 'next' | 'end' | 'invalid' => {
  const b0 = buf[offset];
  const b1 = buf[offset + 1];
  if (b0 === HYPHEN && b1 === HYPHEN) {
    return 'end';
  }
  if (b0 === CR && b1 === LF) {
    return 'next';
  }
  return 'invalid';
};

const flushBodySlice = async (
  state: MultipartParserState,
  slice: Buffer,
  fileHandle: FileHandle,
): Promise<MultipartParserState> => {
  if (slice.length === 0) {
    return state;
  }

  if (state.phase === 'field-body' && state.activeField !== undefined) {
    const nextBytes = state.activeField.bytes + slice.length;
    if (nextBytes > MAX_FIELD_BYTES) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw payloadTooLargeError('Multipart text field exceeds maximum size');
    }
    return {
      ...state,
      activeField: {
        fieldName: state.activeField.fieldName,
        chunks: [...state.activeField.chunks, Buffer.from(slice)],
        bytes: nextBytes,
      },
    };
  }

  if (state.phase === 'file-body' && state.activeFile !== undefined) {
    await writeAllToFile(fileHandle, slice);
    return {
      ...state,
      activeFile: {
        ...state.activeFile,
        bytesWritten: state.activeFile.bytesWritten + slice.length,
      },
    };
  }

  return state;
};

const finalizePart = async (
  state: MultipartParserState,
  finalSlice: Buffer,
  fileHandle: FileHandle,
  tempFilePath: string,
): Promise<MultipartParserState> => {
  const flushed = await flushBodySlice(state, finalSlice, fileHandle);

  if (flushed.phase === 'field-body' && flushed.activeField !== undefined) {
    const value = Buffer.concat([...flushed.activeField.chunks]).toString('utf8');
    return {
      phase: 'part-headers',
      buffer: flushed.buffer,
      totalBytes: flushed.totalBytes,
      preambleBytes: flushed.preambleBytes,
      fields: {
        ...flushed.fields,
        [flushed.activeField.fieldName]: value,
      },
      ...(flushed.file !== undefined ? { file: flushed.file } : {}),
    };
  }

  if (flushed.phase === 'file-body' && flushed.activeFile !== undefined) {
    const fileInfo: MultipartFileInfo = Object.freeze({
      fieldName: flushed.activeFile.fieldName,
      filename: flushed.activeFile.filename,
      contentType: flushed.activeFile.contentType,
      bytesWritten: flushed.activeFile.bytesWritten,
      tempFilePath,
    });
    return {
      phase: 'part-headers',
      buffer: flushed.buffer,
      totalBytes: flushed.totalBytes,
      preambleBytes: flushed.preambleBytes,
      fields: flushed.fields,
      file: fileInfo,
    };
  }

  return {
    phase: 'part-headers',
    buffer: flushed.buffer,
    totalBytes: flushed.totalBytes,
    preambleBytes: flushed.preambleBytes,
    fields: flushed.fields,
    ...(flushed.file !== undefined ? { file: flushed.file } : {}),
  };
};

const processBuffer = async (
  state: MultipartParserState,
  boundaries: BoundaryConfig,
  fileHandle: FileHandle,
  options: MultipartUploadOptions,
): Promise<MultipartParserState> => {
  const buf = state.buffer;

  if (state.phase === 'done') {
    return {
      ...state,
      buffer: Buffer.alloc(0),
    };
  }

  if (state.phase === 'preamble') {
    const idx = buf.indexOf(boundaries.firstBoundary);
    if (idx === -1) {
      const keepTail = boundaries.firstBoundary.length - 1;
      const discarded = Math.max(0, buf.length - keepTail);
      const nextPreambleBytes = state.preambleBytes + discarded;
      if (nextPreambleBytes > MAX_PREAMBLE_BYTES) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw badRequestError('Invalid multipart body: boundary not found');
      }
      return {
        ...state,
        preambleBytes: nextPreambleBytes,
        buffer: Buffer.from(buf.subarray(discarded)),
      };
    }

    const afterIdx = idx + boundaries.firstBoundary.length;
    if (buf.length < afterIdx + 2) {
      return {
        ...state,
        preambleBytes: state.preambleBytes + idx,
        buffer: Buffer.from(buf.subarray(idx)),
      };
    }

    const term = isBoundaryTerminator(buf, afterIdx);
    if (term === 'invalid') {
      return processBuffer(
        {
          ...state,
          preambleBytes: state.preambleBytes + idx + 1,
          buffer: Buffer.from(buf.subarray(idx + 1)),
        },
        boundaries,
        fileHandle,
        options,
      );
    }

    if (term === 'end') {
      return {
        ...state,
        phase: 'done',
        buffer: Buffer.alloc(0),
      };
    }

    return processBuffer(
      {
        ...state,
        phase: 'part-headers',
        buffer: Buffer.from(buf.subarray(afterIdx + 2)),
      },
      boundaries,
      fileHandle,
      options,
    );
  }

  if (state.phase === 'part-headers') {
    const headerEndIdx = buf.indexOf(HEADER_END);
    if (headerEndIdx === -1) {
      if (buf.length > MAX_PART_HEADER_BYTES) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw badRequestError('Multipart part headers exceed maximum size');
      }
      return state;
    }

    const rawHeaders = buf.subarray(0, headerEndIdx).toString('utf8');
    const parsedHeaders = parsePartHeaders(rawHeaders);
    const remaining = Buffer.from(buf.subarray(headerEndIdx + HEADER_END.length));

    if (parsedHeaders.filename !== undefined) {
      if (options.fieldName !== undefined && parsedHeaders.fieldName !== options.fieldName) {
        return processBuffer(
          {
            ...state,
            phase: 'skip-body',
            buffer: remaining,
          },
          boundaries,
          fileHandle,
          options,
        );
      }

      if (state.file !== undefined) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw badRequestError('Multiple file parts are not supported');
      }

      const cleanFilename = sanitizeFilename(parsedHeaders.filename);
      if (cleanFilename.length === 0) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw badRequestError('Uploaded file must have a non-empty filename');
      }

      return processBuffer(
        {
          ...state,
          phase: 'file-body',
          buffer: remaining,
          activeFile: {
            fieldName: parsedHeaders.fieldName,
            filename: cleanFilename,
            contentType: parsedHeaders.contentType,
            bytesWritten: 0,
          },
        },
        boundaries,
        fileHandle,
        options,
      );
    }

    return processBuffer(
      {
        ...state,
        phase: 'field-body',
        buffer: remaining,
        activeField: {
          fieldName: parsedHeaders.fieldName,
          chunks: [],
          bytes: 0,
        },
      },
      boundaries,
      fileHandle,
      options,
    );
  }

  // Body scanning phases: 'field-body' | 'file-body' | 'skip-body'
  const boundaryIdx = buf.indexOf(boundaries.partBoundary);
  if (boundaryIdx === -1) {
    const keepTail = boundaries.partBoundary.length - 1;
    const safeLen = Math.max(0, buf.length - keepTail);
    const flushed =
      safeLen > 0 ? await flushBodySlice(state, buf.subarray(0, safeLen), fileHandle) : state;
    return {
      ...flushed,
      buffer: Buffer.from(buf.subarray(safeLen)),
    };
  }

  const afterIdx = boundaryIdx + boundaries.partBoundary.length;
  if (buf.length < afterIdx + 2) {
    const flushed =
      boundaryIdx > 0
        ? await flushBodySlice(state, buf.subarray(0, boundaryIdx), fileHandle)
        : state;
    return {
      ...flushed,
      buffer: Buffer.from(buf.subarray(boundaryIdx)),
    };
  }

  const term = isBoundaryTerminator(buf, afterIdx);
  if (term === 'invalid') {
    const flushed = await flushBodySlice(state, buf.subarray(0, boundaryIdx + 1), fileHandle);
    return processBuffer(
      {
        ...flushed,
        buffer: Buffer.from(buf.subarray(boundaryIdx + 1)),
      },
      boundaries,
      fileHandle,
      options,
    );
  }

  const finalized = await finalizePart(
    state,
    buf.subarray(0, boundaryIdx),
    fileHandle,
    options.tempFilePath,
  );

  if (term === 'end') {
    return {
      ...finalized,
      phase: 'done',
      buffer: Buffer.alloc(0),
    };
  }

  return processBuffer(
    {
      ...finalized,
      phase: 'part-headers',
      buffer: Buffer.from(buf.subarray(afterIdx + 2)),
    },
    boundaries,
    fileHandle,
    options,
  );
};

const iterateMultipartStream = (
  req: IncomingMessage,
  initialState: MultipartParserState,
  onChunk: (state: MultipartParserState, chunk: Buffer) => Promise<MultipartParserState>,
): Promise<MultipartParserState> => {
  const iterator = req[Symbol.asyncIterator]();

  return new Promise<MultipartParserState>((resolve, reject) => {
    const advance = (state: MultipartParserState): void => {
      iterator.next().then(
        (result: IteratorResult<unknown>): void => {
          if (result.done === true) {
            resolve(state);
            return;
          }

          const chunk = Buffer.isBuffer(result.value)
            ? result.value
            : Buffer.from(result.value as Uint8Array);

          onChunk(state, chunk).then(advance, (err: unknown): void => {
            // AppError is a plain frozen object rather than an Error subclass.
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            reject(err);
          });
        },
        (err: unknown): void => {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
          reject(err);
        },
      );
    };

    advance(initialState);
  });
};

const safeUnlink = async (filePath: string): Promise<void> => {
  try {
    await unlink(filePath);
  } catch {
    // Ignore cleanup errors (e.g., ENOENT if already removed).
  }
};

/**
 * Pure native streaming multipart/form-data parser for video uploads.
 * Scans boundaries using Buffer.indexOf across arbitrary chunk splits, streams the file
 * directly to tempFilePath, enforces maxBytes (413), and cleans up the temp file on failure.
 */
export const parseMultipartVideoUpload = async (
  req: IncomingMessage,
  options: MultipartUploadOptions,
): Promise<MultipartUploadResult> => {
  const boundary = extractBoundary(req.headers['content-type']);
  const declaredLength = parseContentLength(req.headers['content-length']);
  if (declaredLength !== undefined && declaredLength > options.maxBytes) {
    req.pause();
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw payloadTooLargeError(
      `Multipart upload exceeds maximum size of ${options.maxBytes} bytes`,
    );
  }

  const boundaries: BoundaryConfig = {
    firstBoundary: Buffer.from(`--${boundary}`),
    partBoundary: Buffer.from(`\r\n--${boundary}`),
  };

  await mkdir(dirname(options.tempFilePath), { recursive: true });
  const fileHandle = await open(options.tempFilePath, 'w');

  const initialState: MultipartParserState = {
    phase: 'preamble',
    buffer: Buffer.alloc(0),
    totalBytes: 0,
    preambleBytes: 0,
    fields: {},
  };

  try {
    const finalState = await iterateMultipartStream(
      req,
      initialState,
      async (state: MultipartParserState, chunk: Buffer): Promise<MultipartParserState> => {
        const nextTotalBytes = state.totalBytes + chunk.length;
        if (nextTotalBytes > options.maxBytes) {
          req.pause();
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw payloadTooLargeError(
            `Multipart upload exceeds maximum size of ${options.maxBytes} bytes`,
          );
        }

        const combined =
          state.buffer.length === 0 ? chunk : Buffer.concat([state.buffer, chunk]);

        return processBuffer(
          {
            ...state,
            buffer: combined,
            totalBytes: nextTotalBytes,
          },
          boundaries,
          fileHandle,
          options,
        );
      },
    );

    if (finalState.phase !== 'done') {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw badRequestError('Incomplete multipart/form-data payload');
    }

    if (finalState.file === undefined) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw badRequestError('Missing uploaded file in multipart/form-data');
    }

    await fileHandle.close();
    return Object.freeze({
      fields: Object.freeze({ ...finalState.fields }),
      file: finalState.file,
    });
  } catch (error: unknown) {
    await fileHandle.close().catch((): void => undefined);
    await safeUnlink(options.tempFilePath);
    throw error;
  }
};
