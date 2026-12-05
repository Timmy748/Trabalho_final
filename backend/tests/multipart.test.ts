import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseMultipartVideoUpload } from '../src/core/http/multipart.ts';
import { createRequestListener, createRouter, post } from '../src/core/router/router.ts';
import { numberField, schema } from '../src/core/schema/index.ts';

interface TestServer {
  readonly baseUrl: string;
  readonly port: number;
  readonly close: () => Promise<void>;
}

interface MultipartResponsePayload {
  readonly lessonId: number;
  readonly fields: Readonly<Record<string, string>>;
  readonly file: {
    readonly fieldName: string;
    readonly filename: string;
    readonly contentType: string;
    readonly bytesWritten: number;
    readonly tempFilePath: string;
  };
}

interface ErrorResponsePayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

const startMultipartServer = async (
  tempDir: string,
  maxBytes: number,
  fieldName?: string,
): Promise<TestServer> => {
  const lessonParams = schema({
    lesson_id: numberField({ coerce: true, int: true, positive: true }),
  });

  const router = post(createRouter(), '/lessons/:lesson_id/video', {
    paramsSchema: lessonParams,
    rawBody: true,
    handler: async (ctx) => {
      const tempFilePath = join(tempDir, `upload-${ctx.params.lesson_id}.tmp`);
      const parsed = await parseMultipartVideoUpload(ctx.request, {
        maxBytes,
        tempFilePath,
        ...(fieldName !== undefined ? { fieldName } : {}),
      });
      return {
        status: 201,
        body: {
          lessonId: ctx.params.lesson_id,
          fields: parsed.fields,
          file: parsed.file,
        },
      };
    },
  });

  const server = http.createServer(createRequestListener(router));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    port: address.port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err !== undefined) {
            reject(err);
            return;
          }
          resolve();
        });
      }),
  };
};

interface RawHttpResult {
  readonly status: number;
  readonly body: string;
}

const sendChunkedMultipart = (
  port: number,
  path: string,
  contentType: string,
  payload: Buffer,
  chunkSize: number,
  includeContentLength: boolean,
): Promise<RawHttpResult> =>
  new Promise<RawHttpResult>((resolve, reject) => {
    const headers: Readonly<Record<string, string | number>> = {
      'Content-Type': contentType,
      ...(includeContentLength ? { 'Content-Length': payload.length } : {}),
    };

    let settled = false;
    let hasResponse = false;
    let writeTimer: ReturnType<typeof setTimeout> | undefined;

    const clearWriteTimer = (): void => {
      if (writeTimer !== undefined) {
        clearTimeout(writeTimer);
        writeTimer = undefined;
      }
    };

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers,
      },
      (res) => {
        hasResponse = true;
        clearWriteTimer();
        let chunks: readonly Buffer[] = [];
        const finalize = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat([...chunks]).toString('utf8'),
          });
        };
        res.on('data', (chunk: Buffer) => {
          chunks = [...chunks, chunk];
        });
        res.on('end', finalize);
        res.on('close', finalize);
      },
    );

    req.on('error', (err) => {
      clearWriteTimer();
      if (!settled) {
        const code = (err as NodeJS.ErrnoException).code;
        if ((code === 'EPIPE' || code === 'ECONNRESET') && hasResponse) {
          return;
        }
        if (code === 'EPIPE' || code === 'ECONNRESET') {
          setTimeout(() => {
            if (!settled && !hasResponse) {
              settled = true;
              reject(err);
            }
          }, 100);
          return;
        }
        settled = true;
        reject(err);
      }
    });

    let offset = 0;
    const writeNext = (): void => {
      if (settled || hasResponse || req.destroyed || req.writableEnded || req.socket?.destroyed) {
        return;
      }
      if (offset >= payload.length) {
        req.end();
        return;
      }
      const slice = payload.subarray(offset, offset + chunkSize);
      offset += chunkSize;
      req.write(slice);
      writeTimer = setTimeout(writeNext, 5);
    };
    writeNext();
  });

type MultipartInputPart =
  | { readonly kind: 'field'; readonly name: string; readonly value: string }
  | {
      readonly kind: 'file';
      readonly name: string;
      readonly filename: string;
      readonly contentType: string;
      readonly data: Buffer;
    };

const buildMultipartBody = (boundary: string, parts: readonly MultipartInputPart[]): Buffer => {
  const buffers = parts.flatMap((part): readonly Buffer[] => {
    if (part.kind === 'field') {
      return [
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`,
          'utf8',
        ),
      ];
    }
    return [
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\nContent-Type: ${part.contentType}\r\n\r\n`,
        'utf8',
      ),
      part.data,
      Buffer.from('\r\n', 'utf8'),
    ];
  });
  return Buffer.concat([...buffers, Buffer.from(`--${boundary}--\r\n`, 'utf8')]);
};

const fileExists = async (filePath: string): Promise<boolean> => {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
};

describe('native multipart/form-data parser', () => {
  it('parses text fields and streams binary file to disk over real HTTP', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'multipart-test-'));
    const server = await startMultipartServer(tempDir, 1024 * 1024, 'video');

    try {
      const binaryVideo = Buffer.from([
        0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
        0x0d, 0x0a, 0x2d, 0x2d, 0x66, 0x61, 0x6b, 0x65, 0xff, 0xfe, 0x01, 0x02,
      ]);

      const form = new FormData();
      form.append('title', 'Intro to TypeScript');
      form.append('order', '1');
      form.append(
        'video',
        new Blob([binaryVideo], { type: 'video/mp4' }),
        'lesson-01.mp4',
      );

      const res = await fetch(`${server.baseUrl}/lessons/42/video`, {
        method: 'POST',
        body: form,
      });

      assert.equal(res.status, 201);
      const json = (await res.json()) as MultipartResponsePayload;

      assert.equal(json.lessonId, 42);
      assert.deepEqual(json.fields, { title: 'Intro to TypeScript', order: '1' });
      assert.equal(json.file.fieldName, 'video');
      assert.equal(json.file.filename, 'lesson-01.mp4');
      assert.equal(json.file.contentType, 'video/mp4');
      assert.equal(json.file.bytesWritten, binaryVideo.length);

      const savedBytes = await readFile(json.file.tempFilePath);
      assert.equal(Buffer.compare(savedBytes, binaryVideo), 0);
    } finally {
      await server.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('handles boundaries split across tiny 3-byte chunks, quoted boundaries, and false boundary prefixes', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'multipart-split-'));
    const server = await startMultipartServer(tempDir, 1024 * 1024);

    try {
      const boundary = '----SplitBoundaryXYZ987';
      const fileData = Buffer.concat([
        Buffer.from('START-'),
        Buffer.from(`\r\n--${boundary}X-not-a-boundary-`),
        Buffer.from([0x00, 0xff, 0x0d, 0x0a, 0x2d, 0x2d]),
        Buffer.from('-END'),
      ]);

      const body = buildMultipartBody(boundary, [
        { kind: 'field', name: 'notes', value: 'hello world' },
        {
          kind: 'file',
          name: 'video',
          filename: '../../unsafe/path/demo.mp4',
          contentType: 'video/mp4',
          data: fileData,
        },
        { kind: 'field', name: 'after', value: 'trailing field' },
      ]);

      const res = await sendChunkedMultipart(
        server.port,
        '/lessons/7/video',
        `multipart/form-data; boundary="${boundary}"`,
        body,
        3,
        false,
      );

      assert.equal(res.status, 201);
      const json = JSON.parse(res.body) as MultipartResponsePayload;
      assert.deepEqual(json.fields, {
        notes: 'hello world',
        after: 'trailing field',
      });
      assert.equal(json.file.filename, 'demo.mp4');
      assert.equal(json.file.bytesWritten, fileData.length);

      const saved = await readFile(json.file.tempFilePath);
      assert.equal(Buffer.compare(saved, fileData), 0);
    } finally {
      await server.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('returns 413 Payload Too Large and cleans up temp file on maxBytes overflow (both Content-Length and chunked)', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'multipart-limit-'));
    const server = await startMultipartServer(tempDir, 120);

    try {
      const boundary = '----LimitBoundary';
      const oversizedPayload = buildMultipartBody(boundary, [
        {
          kind: 'file',
          name: 'video',
          filename: 'big.mp4',
          contentType: 'video/mp4',
          data: Buffer.alloc(300, 0xab),
        },
      ]);

      // Case 1: With Content-Length header (rejected upfront)
      const resWithLength = await fetch(`${server.baseUrl}/lessons/10/video`, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: new Uint8Array(oversizedPayload),
      });
      assert.equal(resWithLength.status, 413);
      const parsedLenErr = (await resWithLength.json()) as ErrorResponsePayload;
      assert.equal(parsedLenErr.error.code, 'PAYLOAD_TOO_LARGE');
      assert.equal(await fileExists(join(tempDir, 'upload-10.tmp')), false);

      // Case 2: Chunked without Content-Length (rejected mid-stream after partial write)
      const resChunked = await sendChunkedMultipart(
        server.port,
        '/lessons/11/video',
        `multipart/form-data; boundary=${boundary}`,
        oversizedPayload,
        30,
        false,
      );
      assert.equal(resChunked.status, 413);
      const parsedChunkErr = JSON.parse(resChunked.body) as ErrorResponsePayload;
      assert.equal(parsedChunkErr.error.code, 'PAYLOAD_TOO_LARGE');
      assert.equal(await fileExists(join(tempDir, 'upload-11.tmp')), false);
    } finally {
      await server.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('returns 400 and cleans up temp file on invalid multipart headers, missing file, or truncated stream', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'multipart-invalid-'));
    const server = await startMultipartServer(tempDir, 1024 * 1024);

    try {
      // Non-multipart Content-Type
      const wrongType = await fetch(`${server.baseUrl}/lessons/1/video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(wrongType.status, 400);
      assert.equal(await fileExists(join(tempDir, 'upload-1.tmp')), false);

      // Valid multipart with fields only (no file)
      const boundary = '----NoFileBoundary';
      const noFileBody = buildMultipartBody(boundary, [
        { kind: 'field', name: 'title', value: 'Only text' },
      ]);
      const noFileRes = await sendChunkedMultipart(
        server.port,
        '/lessons/2/video',
        `multipart/form-data; boundary=${boundary}`,
        noFileBody,
        16,
        true,
      );
      assert.equal(noFileRes.status, 400);
      assert.equal(await fileExists(join(tempDir, 'upload-2.tmp')), false);

      // Truncated stream (missing closing boundary)
      const fullBody = buildMultipartBody(boundary, [
        {
          kind: 'file',
          name: 'video',
          filename: 'clip.mp4',
          contentType: 'video/mp4',
          data: Buffer.from('partial-video-bytes'),
        },
      ]);
      const truncatedBody = fullBody.subarray(0, fullBody.length - 10);
      const truncatedRes = await sendChunkedMultipart(
        server.port,
        '/lessons/3/video',
        `multipart/form-data; boundary=${boundary}`,
        truncatedBody,
        16,
        true,
      );
      assert.equal(truncatedRes.status, 400);
      assert.equal(await fileExists(join(tempDir, 'upload-3.tmp')), false);
    } finally {
      await server.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
