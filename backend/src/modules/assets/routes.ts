import type { ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { StorageAdapter } from '../../adapters/storage.ts';
import { parseMultipartVideoUpload } from '../../core/http/multipart.ts';
import {
  get,
  post,
  type RouteMiddleware,
  type Router,
  type RouteState,
} from '../../core/router/router.ts';
import { schema, stringField } from '../../core/schema/index.ts';
import { badRequestError, notFoundError } from '../../shared/errors.ts';

export interface AssetsRoutesDeps<TState = RouteState> {
  readonly storage: Pick<
    StorageAdapter,
    | 'createTempUploadPath'
    | 'saveAssetFromTemp'
    | 'statAssetFile'
    | 'openAssetReadStream'
    | 'deleteFileIfExists'
  >;
  readonly requireAuth: RouteMiddleware<unknown, unknown, unknown, TState>;
}

export interface UploadedImageDto {
  readonly url: string;
  readonly fileName: string;
}

const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

const MIME_TO_EXTENSION: Readonly<Record<string, string>> = Object.freeze({
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
});

const EXTENSION_TO_MIME: Readonly<Record<string, string>> = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
});

const assetFileParamSchema = schema({
  file: stringField({ trim: true, nonEmpty: true }),
});

const resolveImageExtension = (contentType: string, filename: string): string => {
  const normalizedMime = (contentType.split(';')[0] ?? '').trim().toLowerCase();
  const fileExt = path.extname(filename).toLowerCase();

  if (normalizedMime === '' || normalizedMime === 'application/octet-stream') {
    if (EXTENSION_TO_MIME[fileExt] !== undefined) {
      return fileExt;
    }
    throw badRequestError('Unsupported image file type. Allowed: PNG, JPEG, WEBP, GIF');
  }

  const mappedExt = MIME_TO_EXTENSION[normalizedMime];
  if (mappedExt === undefined) {
    throw badRequestError(
      'Unsupported image content type. Allowed: image/png, image/jpeg, image/webp, image/gif',
    );
  }

  if (fileExt !== '' && EXTENSION_TO_MIME[fileExt] !== normalizedMime) {
    throw badRequestError('Image file extension does not match Content-Type');
  }

  return fileExt !== '' ? fileExt : mappedExt;
};

const streamToResponse = async (
  res: ServerResponse,
  stream: NodeJS.ReadableStream,
  statusCode: number,
  headers: Readonly<Record<string, string>>,
): Promise<void> => {
  res.statusCode = statusCode;
  Object.entries(headers).forEach(([key, value]: readonly [string, string]): void => {
    res.setHeader(key, value);
  });

  try {
    await pipeline(stream, res);
  } catch (error: unknown) {
    if (res.destroyed || res.closed) {
      return;
    }
    throw error;
  }
};

export const registerAssetsRoutes = <TState = RouteState>(
  router: Router,
  deps: AssetsRoutesDeps<TState>,
): Router => {
  const withUploadImage = post<undefined, undefined, undefined, TState>(
    router,
    '/uploads/image',
    {
      middlewares: [deps.requireAuth],
      rawBody: true,
      handler: async (ctx) => {
        const tempFilePath = await deps.storage.createTempUploadPath();
        try {
          const parsed = await parseMultipartVideoUpload(ctx.request, {
            maxBytes: MAX_IMAGE_UPLOAD_BYTES,
            tempFilePath,
          });
          if (parsed.file.bytesWritten === 0) {
            throw badRequestError('Uploaded image file must not be empty');
          }
          const extension = resolveImageExtension(parsed.file.contentType, parsed.file.filename);
          const fileName = await deps.storage.saveAssetFromTemp(
            parsed.file.tempFilePath,
            extension,
          );
          const body: UploadedImageDto = Object.freeze({
            url: `/assets/${fileName}`,
            fileName,
          });
          return { status: 201, body };
        } catch (error: unknown) {
          await deps.storage.deleteFileIfExists(tempFilePath).catch(() => undefined);
          throw error;
        }
      },
    },
  );

  return get<typeof assetFileParamSchema, undefined, undefined, TState>(
    withUploadImage,
    '/assets/:file',
    {
      paramsSchema: assetFileParamSchema,
      handler: async (ctx) => {
        const fileStat = await deps.storage.statAssetFile(ctx.params.file);
        if (fileStat === null) {
          throw notFoundError('Asset not found');
        }
        const stream = deps.storage.openAssetReadStream(fileStat.fullPath);
        await streamToResponse(ctx.response, stream, 200, {
          'Content-Type': fileStat.contentType,
          'Content-Length': String(fileStat.size),
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
        return;
      },
    },
  );
};
