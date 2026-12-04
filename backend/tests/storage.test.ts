import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import {
  createStorageAdapter,
  getVideoContentType,
  type StorageAdapter,
} from '../src/adapters/storage.js';
import { isAppError } from '../src/shared/errors.js';

const readStreamToBuffer = async (stream: NodeJS.ReadableStream): Promise<Buffer> => {
  const readNext = async (
    iterator: AsyncIterator<string | Buffer>,
    acc: readonly Buffer[],
  ): Promise<readonly Buffer[]> => {
    const step = await iterator.next();
    if (step.done) {
      return acc;
    }
    const buf = Buffer.isBuffer(step.value) ? step.value : Buffer.from(step.value);
    return readNext(iterator, [...acc, buf]);
  };
  const buffers = await readNext(stream[Symbol.asyncIterator](), []);
  return Buffer.concat(buffers);
};

describe('StorageAdapter', () => {
  let baseDir: string;
  let storage: StorageAdapter;

  beforeEach(async () => {
    baseDir = await mkdtemp(path.join(tmpdir(), 'courses-storage-test-'));
    storage = createStorageAdapter(baseDir);
  });

  afterEach(async () => {
    await rm(baseDir, { recursive: true, force: true });
  });

  it('creates videos, assets, and tmp directories via ensureDirectories', async () => {
    await storage.ensureDirectories();

    const [videosStat, assetsStat, tmpStat] = await Promise.all([
      stat(path.join(baseDir, 'videos')),
      stat(path.join(baseDir, 'assets')),
      stat(path.join(baseDir, 'tmp')),
    ]);

    assert.equal(videosStat.isDirectory(), true);
    assert.equal(assetsStat.isDirectory(), true);
    assert.equal(tmpStat.isDirectory(), true);
  });

  it('creates temp upload paths with normalized extensions and deletes files idempotently', async () => {
    const mp4Path = await storage.createTempUploadPath('MP4');
    assert.equal(path.dirname(mp4Path), path.join(baseDir, 'tmp'));
    assert.equal(path.extname(mp4Path), '.mp4');

    const dotMovPath = await storage.createTempUploadPath('.mov');
    assert.equal(path.extname(dotMovPath), '.mov');

    const noExtPath = await storage.createTempUploadPath();
    assert.equal(path.extname(noExtPath), '');

    await writeFile(mp4Path, 'temp-data');
    await storage.deleteFileIfExists(mp4Path);
    await assert.rejects(stat(mp4Path), { code: 'ENOENT' });

    // Deleting a non-existent file succeeds silently
    await storage.deleteFileIfExists(mp4Path);

    await assert.rejects(
      () => storage.createTempUploadPath('../mp4'),
      (err: unknown) => isAppError(err) && err.statusCode === 400,
    );
  });

  it('rejects path traversal and unsafe lesson video inputs', async () => {
    const unsafeFiles = [
      '../secret',
      '..\\x',
      'sub/file.ts',
      'sub\\file.ts',
      'file.ts\0.png',
      '',
      '   ',
      '.hidden',
      '.',
      '..',
      ' master.m3u8',
      'master.m3u8 ',
    ];

    for (const unsafeFile of unsafeFiles) {
      assert.throws(
        () => storage.resolveSafeLessonVideoFile(1, unsafeFile),
        (err: unknown) => isAppError(err) && err.statusCode === 400,
        `Expected rejection for unsafe file name: ${JSON.stringify(unsafeFile)}`,
      );

      await assert.rejects(
        () => storage.statLessonVideoFile(1, unsafeFile),
        (err: unknown) => isAppError(err) && err.statusCode === 400,
        `Expected stat rejection for unsafe file name: ${JSON.stringify(unsafeFile)}`,
      );
    }

    const invalidLessonIds = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY];
    for (const badId of invalidLessonIds) {
      assert.throws(
        () => storage.resolveSafeLessonVideoFile(badId, 'master.m3u8'),
        (err: unknown) => isAppError(err) && err.statusCode === 400,
      );
      assert.throws(
        () => storage.getLessonVideoDir(badId),
        (err: unknown) => isAppError(err) && err.statusCode === 400,
      );
    }

    const validPath = storage.resolveSafeLessonVideoFile(42, '720p_001.ts');
    assert.equal(validPath, path.join(baseDir, 'videos', '42', '720p_001.ts'));
  });

  it('saves temp stream within maxBytes limit and cleans up on overflow or stream error', async () => {
    const validSource = Readable.from([Buffer.from('hello '), Buffer.from('world')]);
    const saved = await storage.saveTempStream(validSource, 11, '.mp4');

    assert.equal(saved.bytesWritten, 11);
    assert.equal(path.dirname(saved.filePath), path.join(baseDir, 'tmp'));
    assert.equal(await readFile(saved.filePath, 'utf8'), 'hello world');
    await storage.deleteFileIfExists(saved.filePath);

    // Overflow test: 12 bytes with maxBytes = 10 must throw 413 and delete partial file
    const overflowSource = Readable.from([
      Buffer.from('12345'),
      Buffer.from('67890'),
      Buffer.from('AB'),
    ]);
    await assert.rejects(
      () => storage.saveTempStream(overflowSource, 10, '.mp4'),
      (err: unknown) =>
        isAppError(err) && err.code === 'PAYLOAD_TOO_LARGE' && err.statusCode === 413,
    );

    const tmpEntriesAfterOverflow = await readdir(path.join(baseDir, 'tmp'));
    assert.deepEqual(tmpEntriesAfterOverflow, []);

    // Stream error test: partial temp file must also be cleaned up
    const errorStream = new PassThrough();
    const savePromise = storage.saveTempStream(errorStream, 1024, '.mp4');
    errorStream.write(Buffer.from('partial'));
    errorStream.destroy(new Error('upstream read failure'));

    await assert.rejects(savePromise, { message: 'upstream read failure' });
    const tmpEntriesAfterError = await readdir(path.join(baseDir, 'tmp'));
    assert.deepEqual(tmpEntriesAfterError, []);
  });

  it('stats lesson video files with correct MIME types and streams full or ranged content', async () => {
    assert.equal(getVideoContentType('master.m3u8'), 'application/vnd.apple.mpegurl');
    assert.equal(getVideoContentType('720p.M3U8'), 'application/vnd.apple.mpegurl');
    assert.equal(getVideoContentType('720p_000.ts'), 'video/mp2t');
    assert.equal(getVideoContentType('init.m4s'), 'video/iso.segment');
    assert.equal(getVideoContentType('unknown.bin'), 'application/octet-stream');

    assert.equal(await storage.statLessonVideoFile(7, 'master.m3u8'), null);

    const lessonDir = await storage.ensureLessonVideoDir(7);
    const playlistPath = path.join(lessonDir, 'master.m3u8');
    const segmentPath = path.join(lessonDir, '720p_000.ts');
    const m4sPath = path.join(lessonDir, 'seg.m4s');
    const otherPath = path.join(lessonDir, 'meta.json');

    await Promise.all([
      writeFile(playlistPath, '#EXTM3U\n#EXT-X-VERSION:3\n'),
      writeFile(segmentPath, '0123456789ABCDEF'),
      writeFile(m4sPath, 'm4s-bytes'),
      writeFile(otherPath, '{}'),
    ]);

    const playlistStat = await storage.statLessonVideoFile(7, 'master.m3u8');
    assert.deepEqual(playlistStat, {
      fullPath: playlistPath,
      size: 25,
      contentType: 'application/vnd.apple.mpegurl',
    });

    const segmentStat = await storage.statLessonVideoFile(7, '720p_000.ts');
    assert.deepEqual(segmentStat, {
      fullPath: segmentPath,
      size: 16,
      contentType: 'video/mp2t',
    });

    const m4sStat = await storage.statLessonVideoFile(7, 'seg.m4s');
    assert.equal(m4sStat?.contentType, 'video/iso.segment');

    const otherStat = await storage.statLessonVideoFile(7, 'meta.json');
    assert.equal(otherStat?.contentType, 'application/octet-stream');

    const fullBuffer = await readStreamToBuffer(storage.openLessonVideoReadStream(segmentPath));
    assert.equal(fullBuffer.toString('utf8'), '0123456789ABCDEF');

    const rangeBuffer = await readStreamToBuffer(
      storage.openLessonVideoReadStream(segmentPath, { start: 2, end: 6 }),
    );
    assert.equal(rangeBuffer.toString('utf8'), '23456');

    assert.throws(
      () => storage.openLessonVideoReadStream(path.join(baseDir, 'tmp', 'secret.ts')),
      (err: unknown) => isAppError(err) && err.statusCode === 400,
    );
    assert.throws(
      () => storage.openLessonVideoReadStream(segmentPath, { start: 5, end: 2 }),
      (err: unknown) => isAppError(err) && err.statusCode === 400,
    );
  });

  it('deletes an entire lesson video directory without affecting other lessons', async () => {
    const dir1 = await storage.ensureLessonVideoDir(10);
    const dir2 = await storage.ensureLessonVideoDir(20);

    await writeFile(path.join(dir1, 'master.m3u8'), '#EXTM3U\n');
    await writeFile(path.join(dir1, '720p_000.ts'), 'ts-10');
    await writeFile(path.join(dir2, 'master.m3u8'), '#EXTM3U\n');

    await storage.deleteLessonVideos(10);

    await assert.rejects(stat(dir1), { code: 'ENOENT' });
    const stat2 = await storage.statLessonVideoFile(20, 'master.m3u8');
    assert.notEqual(stat2, null);

    // Deleting a non-existent lesson video directory is idempotent
    await storage.deleteLessonVideos(999);
  });
});
