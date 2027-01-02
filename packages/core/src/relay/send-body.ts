import type { ClientRequest } from "node:http";
import type { Readable } from "node:stream";

const drained = (request: ClientRequest) =>
  new Promise<void>((resolve) => {
    const done = () => {
      request.off("drain", done);
      request.off("close", done);
      resolve();
    };
    request.on("drain", done);
    request.on("close", done);
  });

/**
 * Streams the body into a request and ends that. It never destroys the body,
 * and fails with its error or with what `onBytes` throws.
 */
export const sendBody = async (
  body: Readable,
  request: ClientRequest,
  onBytes: (total: number) => void = () => undefined,
) => {
  let total = 0;
  for await (const chunk of body.iterator({
    destroyOnReturn: false,
  }) as AsyncIterable<Buffer>) {
    total += chunk.byteLength;
    onBytes(total);
    // After an early answer the rest is read and dropped.
    if (request.destroyed) continue;
    if (!request.write(chunk)) await drained(request);
  }
  if (!request.destroyed) request.end();
};
