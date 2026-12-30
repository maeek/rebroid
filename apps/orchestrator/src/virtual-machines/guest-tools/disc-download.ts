import { createHash } from 'node:crypto';
import { pipeline, Readable, Transform } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { BadGatewayException, BadRequestException } from '@nestjs/common';
import {
  guestToolsLimits,
  isDiscImageName,
  isGuestToolsUrl,
} from '@rebroid/core/virtual-machines/limits';
import { errorBody } from '../../common/errors/error-body';

const answerTimeoutMs = 20_000;
/** How long the server may send nothing while Rebroid waits for more. */
const silenceMs = 60_000;
const redirects = 5;
const megabyte = 1024 ** 2;

/** Every ISO 9660 image has this mark at the start of its volume descriptors. */
const discMark = { at: 32_769, text: 'CD001' } as const;

const unavailable = (message: string, cause?: unknown) =>
  new BadGatewayException(errorBody('guest_tools_link_unavailable', message), {
    cause,
  });
const notADisc = () =>
  new BadRequestException(
    errorBody('guest_tools_not_a_disc', 'The file is not an ISO image.'),
  );

/** What a download failed for, in words an administrator may read. */
export class DiscDownloadError extends Error {}

/**
 * The next address of a redirect. The server of the default link answers over
 * HTTPS but redirects to HTTP on the same path, so HTTP becomes HTTPS here.
 */
const redirectTarget = (location: string, from: string): string | null => {
  const next = URL.parse(location, from);
  if (!next) return null;
  if (next.protocol === 'http:' && next.port === '') next.protocol = 'https:';
  return isGuestToolsUrl(next.href) ? next.href : null;
};

const request = async (link: string, signal: AbortSignal) => {
  let url = link;
  for (let step = 0; step <= redirects; step += 1) {
    const response = await fetch(url, {
      redirect: 'manual',
      signal,
      // A compressed answer would not have the size that it is announced with.
      headers: { 'accept-encoding': 'identity' },
    });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location)
      return { url, response };
    await response.body?.cancel();
    const next = redirectTarget(location, url);
    if (!next) throw unavailable('The link leads to an address without HTTPS.');
    url = next;
  }
  throw unavailable('The link redirects too many times.');
};

/** The name of the volume: that of the file, which says its version, when it is safe to use. */
const fileNameOf = (url: string): string => {
  const name = new URL(url).pathname.split('/').at(-1) ?? '';
  return isDiscImageName(name) && /^[A-Za-z0-9][\w.-]{0,121}$/.test(name)
    ? name
    : 'guest-tools.iso';
};

export interface DiscDownload {
  /** Where the redirects ended. */
  host: string;
  name: string;
  sizeBytes: number;
  /**
   * The image. It fails with a `DiscDownloadError` when it is no disc, hashes
   * to something else than `sha256`, or stops coming.
   */
  body: Readable;
  /** What the image hashed to, once the body has ended. */
  sha256: () => string;
  cancel: () => void;
}

/** Asks for the image and answers once the server has said how large it is. */
export const openDiscDownload = async (
  link: string,
  {
    sha256: expected,
    signal,
    onProgress,
  }: {
    sha256: string | null;
    signal: AbortSignal;
    onProgress: (megabytes: number) => void;
  },
): Promise<DiscDownload> => {
  const stop = new AbortController();
  const answerTimer = setTimeout(
    () => stop.abort(new Error('The server did not answer.')),
    answerTimeoutMs,
  );
  const any = AbortSignal.any([signal, stop.signal]);
  const { url, response } = await request(link, any)
    .catch((error: unknown) => {
      if (error instanceof BadGatewayException) throw error;
      throw unavailable('The server behind the link did not answer.', error);
    })
    .finally(() => clearTimeout(answerTimer));
  const refuse = async (error: Error): Promise<never> => {
    await response.body?.cancel();
    throw error;
  };
  if (!response.ok || !response.body) {
    return refuse(
      unavailable(`The server answered with status ${response.status}.`),
    );
  }
  const sizeBytes = Number(response.headers.get('content-length') ?? 0);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1)
    return refuse(
      unavailable('The server does not say how large the file is.'),
    );
  if (sizeBytes > guestToolsLimits.bytes) {
    return refuse(
      new BadRequestException(
        errorBody('payload_too_large', 'The image is larger than 8 GiB.'),
      ),
    );
  }
  if (sizeBytes < discMark.at + discMark.text.length) return refuse(notADisc());

  const hash = createHash('sha256');
  let digest = '';
  let received = 0;
  let head: Buffer | null = Buffer.alloc(0);
  let silence: NodeJS.Timeout | undefined;
  const body = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      silence?.refresh();
      if (head) {
        head = Buffer.concat([head, chunk]);
        const end = discMark.at + discMark.text.length;
        if (head.length >= end) {
          const mark = head.toString('latin1', discMark.at, end);
          head = null;
          if (mark !== discMark.text) {
            done(new DiscDownloadError('The file is not an ISO image.'));
            return;
          }
        }
      }
      hash.update(chunk);
      const before = Math.floor(received / megabyte);
      received += chunk.length;
      const now = Math.floor(received / megabyte);
      if (now !== before) onProgress(now);
      done(null, chunk);
    },
    flush(done) {
      digest = hash.digest('hex');
      if (expected && digest !== expected) {
        done(
          new DiscDownloadError(
            `The image has another SHA-256 than the one that was entered: ${digest}`,
          ),
        );
        return;
      }
      done();
    },
  });
  silence = setTimeout(() => {
    // The host that stores the image may be the slow one.
    if (body.readableLength >= body.readableHighWaterMark) silence?.refresh();
    else body.destroy(new DiscDownloadError('The server stopped sending.'));
  }, silenceMs);
  silence.unref();
  pipeline(
    Readable.fromWeb(response.body as ReadableStream<Uint8Array>, {
      signal: any,
    }),
    body,
    () => clearTimeout(silence),
  );
  return {
    host: new URL(url).host,
    name: fileNameOf(url),
    sizeBytes,
    body,
    sha256: () => digest,
    cancel: () => {
      body.on('error', () => undefined);
      stop.abort();
      body.destroy();
    },
  };
};
