import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import {
  parseJsonBody,
  readBoundedStream,
} from '../../common/bounded-json-response';
import { ResponseBodyLimitError } from '../../common/bounded-response-body';
import {
  StreamRelayError,
  type WorkspaceFileContent,
  type WorkspaceFolderEntry,
} from './stream-relay.port';

const maxScreenshotBytes = 32 * 1024 * 1024;
const maxListingBytes = 16 * 1024 * 1024;

const listingSchema = z.object({
  entries: z.array(
    z.object({
      name: z.string(),
      is_dir: z.boolean(),
      size: z.number().nullable(),
      mtime: z.string(),
    }),
  ),
});

interface AnswerTime {
  signal?: AbortSignal;
  withinMs: number;
}

/** Reads an answer to its end. */
const whole = async (
  body: IncomingMessage,
  maxBytes: number,
  { signal, withinMs }: AnswerTime,
) => {
  const late = AbortSignal.timeout(withinMs);
  const close = () => body.destroy();
  const ends = signal ? AbortSignal.any([signal, late]) : late;
  ends.addEventListener('abort', close, { once: true });
  if (ends.aborted) close();
  try {
    return await readBoundedStream(body, maxBytes);
  } catch (cause) {
    signal?.throwIfAborted();
    throw new StreamRelayError(
      cause instanceof ResponseBodyLimitError
        ? 'upstream_refused'
        : 'unavailable',
      { cause },
    );
  } finally {
    ends.removeEventListener('abort', close);
  }
};

/** What a workspace answers with its picture, through the relay or an agent. */
export const screenshotIn = (body: IncomingMessage, time: AnswerTime) =>
  whole(body, maxScreenshotBytes, time);

/** What it answers with the entries of a folder. */
export const folderIn = async (
  body: IncomingMessage,
  time: AnswerTime,
): Promise<WorkspaceFolderEntry[]> => {
  const text = await whole(body, maxListingBytes, time);
  try {
    return parseJsonBody(text.toString(), listingSchema).entries.map(
      ({ name, is_dir, size, mtime }) => ({
        name,
        isFolder: is_dir,
        bytes: is_dir ? null : size,
        modified: mtime,
      }),
    );
  } catch (cause) {
    throw new StreamRelayError('upstream_refused', { cause });
  }
};

/** What it answers with a file, which goes on while the caller reads it. */
export const fileIn = (body: IncomingMessage): WorkspaceFileContent => {
  const bytes = Number(body.headers['content-length'] ?? NaN);
  return { bytes: Number.isSafeInteger(bytes) ? bytes : null, body };
};
