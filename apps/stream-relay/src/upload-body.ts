import type { ClientRequest, IncomingMessage } from "node:http";
import { InvalidRequestError } from "./relay-error";

export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;

export const uploadTooLarge = () =>
  new InvalidRequestError(413, "The upload is too large.");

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

/** Streams the caller's body into the workspace's request, up to the size limit. */
export const sendUploadBody = async (
  caller: IncomingMessage,
  workspace: ClientRequest,
) => {
  let bytes = 0;
  for await (const chunk of caller.iterator({ destroyOnReturn: false })) {
    bytes += chunk.byteLength;
    if (bytes > MAX_UPLOAD_BYTES) {
      caller.resume();
      throw uploadTooLarge();
    }
    // After an early answer the rest is read and dropped.
    if (workspace.destroyed) continue;
    if (!workspace.write(chunk)) await drained(workspace);
  }
  if (!workspace.destroyed) workspace.end();
};
