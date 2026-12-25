import type { ClientMessage } from "./client-parser";
import { clipboardFlag, encoding } from "./constants";
import { encodeSetEncodings } from "./messages";

/** What the session's capabilities allow. */
export interface FilterPolicy {
  /** Keyboard, pointer and desktop resize. */
  control: boolean;
  clipboard: boolean;
  /** Something else holds the resolution: SetDesktopSize is dropped. */
  resizeLocked: boolean;
  /** Something else uses the guest's clipboard: the viewer may read it but not change it. */
  clipboardLocked: boolean;
}

export type FilterResult =
  | { action: "pass" }
  | { action: "drop" }
  /** Forward these bytes in place of the message. */
  | { action: "rewrite"; bytes: Buffer };

const pass: FilterResult = { action: "pass" };
const drop: FilterResult = { action: "drop" };

/**
 * Pseudo-encodings no viewer may negotiate: audio is not supported, XVP can
 * power off the VM, and extended mouse buttons make a PointerEvent one byte
 * longer than `ClientMessageParser` reads.
 */
const alwaysRemoved: ReadonlySet<number> = new Set([
  encoding.extendedMouseButtons,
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
 * Whether a message puts something on the guest's clipboard. A message may name
 * several actions. QEMU looks at caps first and then at the changing ones.
 */
const changesClipboard = (
  message: Extract<ClientMessage, { type: "clientCutText" }>,
) => {
  if (!message.extended || message.payloadLength < 4) return true;
  const flags = message.raw.readUInt32BE(8);
  if (flags & clipboardFlag.caps) return false;
  const reads = flags & (clipboardFlag.request | clipboardFlag.peek);
  return (
    !reads || (flags & (clipboardFlag.notify | clipboardFlag.provide)) !== 0
  );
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
      return policy.clipboard &&
        !(policy.clipboardLocked && changesClipboard(message))
        ? pass
        : drop;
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
