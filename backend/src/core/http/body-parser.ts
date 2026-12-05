import type { IncomingMessage } from 'node:http';
import { badRequestError, payloadTooLargeError } from '../../shared/errors.ts';
import type { DefaultQuery } from './types.ts';

export interface ParsedRequestUrl {
  readonly pathname: string;
  readonly query: DefaultQuery;
}

const BODYLESS_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

const parseSearchParams = (searchParams: URLSearchParams): DefaultQuery => {
  const uniqueKeys = [...new Set(searchParams.keys())];
  const entries = uniqueKeys.map((key: string): readonly [string, string | readonly string[]] => {
    const values = searchParams.getAll(key);
    const value: string | readonly string[] =
      values.length <= 1 ? (values[0] ?? '') : Object.freeze([...values]);
    return [key, value];
  });
  return Object.freeze(Object.fromEntries(entries));
};

export const parseRequestUrl = (req: IncomingMessage): ParsedRequestUrl => {
  const rawUrl = req.url ?? '/';
  const fullUrl =
    rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? rawUrl
      : `http://localhost${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`;

  try {
    const parsed = new URL(fullUrl);
    return Object.freeze({
      pathname: parsed.pathname,
      query: parseSearchParams(parsed.searchParams),
    });
  } catch {
    throw badRequestError('Invalid request URL');
  }
};

interface ReadBufferState {
  readonly chunks: readonly Buffer[];
  readonly totalBytes: number;
}

const readStreamWithLimit = (req: IncomingMessage, maxBytes: number): Promise<Buffer> => {
  const iterator = req[Symbol.asyncIterator]();

  return new Promise<Buffer>((resolve, reject) => {
    const advance = (state: ReadBufferState): void => {
      iterator.next().then(
        (result: IteratorResult<unknown>): void => {
          if (result.done === true) {
            resolve(Buffer.concat([...state.chunks]));
            return;
          }

          const chunk = Buffer.isBuffer(result.value)
            ? result.value
            : Buffer.from(result.value as Uint8Array);
          const nextTotal = state.totalBytes + chunk.length;

          if (nextTotal > maxBytes) {
            req.pause();
            reject(
              payloadTooLargeError(`Request body exceeds maximum size of ${maxBytes} bytes`),
            );
            return;
          }

          advance({
            chunks: [...state.chunks, chunk],
            totalBytes: nextTotal,
          });
        },
        (err: unknown): void => {
          reject(err);
        },
      );
    };

    advance({ chunks: [], totalBytes: 0 });
  });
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

const shouldReadBody = (req: IncomingMessage): boolean => {
  const method = (req.method ?? 'GET').toUpperCase();
  const contentLength = parseContentLength(req.headers['content-length']);
  const hasTransferEncoding = req.headers['transfer-encoding'] !== undefined;
  const contentType = req.headers['content-type'] ?? '';
  const hasJsonContentType = contentType.toLowerCase().includes('json');

  if (contentLength === 0 && !hasTransferEncoding) {
    return false;
  }
  if (contentLength !== undefined && contentLength > 0) {
    return true;
  }
  if (hasTransferEncoding || hasJsonContentType) {
    return true;
  }
  return !BODYLESS_METHODS.has(method);
};

export const readJsonBody = async (
  req: IncomingMessage,
  maxJsonBodyBytes: number,
): Promise<unknown> => {
  const declaredLength = parseContentLength(req.headers['content-length']);
  if (declaredLength !== undefined && declaredLength > maxJsonBodyBytes) {
    req.pause();
    throw payloadTooLargeError(`Request body exceeds maximum size of ${maxJsonBodyBytes} bytes`);
  }

  if (!shouldReadBody(req)) {
    return undefined;
  }

  const rawBuffer = await readStreamWithLimit(req, maxJsonBodyBytes);
  if (rawBuffer.length === 0) {
    return undefined;
  }

  const rawText = rawBuffer.toString('utf8').trim();
  if (rawText.length === 0) {
    return undefined;
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw badRequestError('Invalid JSON request body');
  }
};
