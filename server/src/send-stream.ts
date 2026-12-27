import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebStream } from 'node:stream/web';
import type { Response } from 'express';

/**
 * Sends a stored file. If the store or the visitor drops the connection halfway, only this download ends; with a plain
 * pipe() the error would have no one to handle it and stop the whole server
 */
export async function sendStream(stream: ReadableStream<Uint8Array>, res: Response) {
  try {
    await pipeline(Readable.fromWeb(stream as WebStream), res);
  } catch (err) {
    if ((err as { code?: string }).code !== 'ERR_STREAM_PREMATURE_CLOSE') {
      console.error('A file could not be sent in full:', err instanceof Error ? err.message : err);
    }
    res.destroy();
  }
}
