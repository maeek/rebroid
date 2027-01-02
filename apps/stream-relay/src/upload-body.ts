import type { ClientRequest, IncomingMessage } from "node:http";
import { sendBody } from "@rebroid/core/relay/send-body";
import { InvalidRequestError } from "./relay-error";

export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;

export const uploadTooLarge = () =>
  new InvalidRequestError(413, "The upload is too large.");

/** Streams the caller's body into the workspace's request, up to the size limit. */
export const sendUploadBody = (
  caller: IncomingMessage,
  workspace: ClientRequest,
) =>
  sendBody(caller, workspace, (total) => {
    if (total <= MAX_UPLOAD_BYTES) return;
    caller.resume();
    throw uploadTooLarge();
  });
