import type { ClientMessage } from "./client-parser";
import { encoding } from "./constants";
import { encodeSetEncodings } from "./messages";

/** What the session's capabilities allow. */
export interface FilterPolicy {
  /** Keyboard, pointer and desktop resize. */
  control: boolean;
  clipboard: boolean;
  /** Something else holds the resolution: SetDesktopSize is dropped. */
  resizeLocked: boolean;
}

export type FilterResult =
  | { action: "pass" }
  | { action: "drop" }
  /** Forward these bytes in place of the message. */
  | { action: "rewrite"; bytes: Buffer };

const pass: FilterResult = { action: "pass" };
const drop: FilterResult = { action: "drop" };

/** Pseudo-encodings no viewer may negotiate: audio is not supported, and XVP can power off the VM. */
const alwaysRemoved: ReadonlySet<number> = new Set([
  encoding.qemuAudio,
  encoding.xvp,
]);

const filterSetEncodings = (
  encodings: readonly number[],
  policy: FilterPolicy,
): FilterResult => {
  const kept = encodings.filter(
    (value) =>
      !alwaysRemoved.has(value) &&
      (policy.clipboard || value !== encoding.extendedClipboard),
  );
  return kept.length === encodings.length
    ? pass
    : { action: "rewrite", bytes: encodeSetEncodings(kept) };
};

/**
 * Decides what to do with one parsed client message. Pure: the same message
 * and policy always give the same answer.
 */
export const filterClientMessage = (
  message: ClientMessage,
  policy: FilterPolicy,
): FilterResult => {
  switch (message.type) {
    case "keyEvent":
    case "pointerEvent":
    case "qemuExtendedKeyEvent":
      return policy.control ? pass : drop;
    case "setDesktopSize":
      return policy.control && !policy.resizeLocked ? pass : drop;
    case "clientCutText":
      return policy.clipboard ? pass : drop;
    case "qemuAudio":
      return drop;
    case "setEncodings":
      return filterSetEncodings(message.encodings, policy);
    case "setPixelFormat":
    case "framebufferUpdateRequest":
    case "enableContinuousUpdates":
    case "clientFence":
      return pass;
  }
};
