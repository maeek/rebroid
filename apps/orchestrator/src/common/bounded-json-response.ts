import type { z } from 'zod';
import {
  readBoundedResponseBody,
  ResponseBodyLimitError,
} from './bounded-response-body';

/** Default cap for JSON bodies from internal services. */
const DEFAULT_MAX_JSON_RESPONSE_BYTES = 1024 * 1024;

export type InvalidResponseBodyReason = 'invalid_json' | 'unexpected_shape';

/** A response body that is not JSON or not the expected shape. Never carries the body. */
export class InvalidResponseBodyError extends Error {
  constructor(readonly reason: InvalidResponseBodyReason) {
    super(
      reason === 'invalid_json'
        ? 'Response body is not valid JSON.'
        : 'Response body does not match the expected shape.',
    );
    this.name = 'InvalidResponseBodyError';
  }
}

export interface BoundedJsonOptions<T = unknown> {
  /** Defaults to {@link DEFAULT_MAX_JSON_RESPONSE_BYTES}. */
  maxBytes?: number;
  schema?: z.ZodType<T>;
}

/**
 * Parses JSON text. An empty body parses to `undefined`, which a schema may
 * accept or reject.
 */
export function parseJsonBody<T = unknown>(
  text: string,
  schema?: z.ZodType<T>,
): T {
  let value: unknown;
  if (text.trim()) {
    try {
      value = JSON.parse(text) as unknown;
    } catch {
      throw new InvalidResponseBodyError('invalid_json');
    }
  }
  if (!schema) return value as T;
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new InvalidResponseBodyError('unexpected_shape');
  return parsed.data;
}

const assertDeclaredLength = (
  contentLength: string | string[] | null | undefined,
  maxBytes: number,
) => {
  const declared = Number(
    Array.isArray(contentLength) ? contentLength[0] : contentLength,
  );
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ResponseBodyLimitError('Response body exceeds its byte limit.');
  }
};

/** Reads a fetch response body as text, stopping and canceling at `maxBytes`. */
export async function readBoundedResponseText(
  response: Response,
  maxBytes = DEFAULT_MAX_JSON_RESPONSE_BYTES,
) {
  try {
    assertDeclaredLength(response.headers.get('content-length'), maxBytes);
  } catch (error) {
    void response.body?.cancel().catch(() => undefined);
    throw error;
  }
  const body = await readBoundedResponseBody(response, maxBytes);
  return body?.text ?? '';
}

/**
 * Reads a fetch response as bounded JSON. Throws {@link ResponseBodyLimitError}
 * past the cap and {@link InvalidResponseBodyError} for malformed bodies.
 */
export async function readBoundedJsonResponse<T = unknown>(
  response: Response,
  { maxBytes, schema }: BoundedJsonOptions<T> = {},
): Promise<T> {
  const text = await readBoundedResponseText(response, maxBytes);
  return parseJsonBody(text, schema);
}

interface ReadableByteStream extends AsyncIterable<unknown> {
  headers?: Record<string, string | string[] | undefined>;
  destroy?: (error?: Error) => unknown;
}

/**
 * Reads a Node.js stream, such as an `http.IncomingMessage`, and destroys it at
 * `maxBytes`.
 */
export async function readBoundedStream(
  stream: ReadableByteStream,
  maxBytes = DEFAULT_MAX_JSON_RESPONSE_BYTES,
) {
  try {
    assertDeclaredLength(stream.headers?.['content-length'], maxBytes);
  } catch (error) {
    stream.destroy?.();
    throw error;
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of stream) {
    const data =
      typeof chunk === 'string'
        ? new TextEncoder().encode(chunk)
        : (chunk as Uint8Array);
    bytes += data.byteLength;
    if (bytes > maxBytes) {
      // Leaving the loop destroys the stream and releases its socket.
      throw new ResponseBodyLimitError('Response body exceeds its byte limit.');
    }
    chunks.push(data);
  }
  return Buffer.concat(chunks);
}

/** Reads a Node.js stream as text and destroys it at `maxBytes`. */
export const readBoundedStreamText = async (
  stream: ReadableByteStream,
  maxBytes?: number,
) => new TextDecoder().decode(await readBoundedStream(stream, maxBytes));
