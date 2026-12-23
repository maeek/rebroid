/** What a console's viewer may do. `view` is always allowed. */
export interface ConsoleCapabilities {
  control: boolean;
  clipboard: boolean;
}

/**
 * What the pipe enforces on a viewer's messages: the filter's policy.
 * `resizeLocked` is set while something else holds the resolution.
 */
export interface ConsolePolicy extends ConsoleCapabilities {
  resizeLocked: boolean;
  /** Set while something else uses the guest's clipboard. */
  clipboardLocked: boolean;
}

/** What an automation holding the machine's console takes from its viewers. */
export interface ConsoleAutomationHold {
  /** Desktop resizes are dropped. */
  resizeLocked: boolean;
  /** Key and pointer input is dropped, and so is text for the guest's clipboard. */
  blockInput: boolean;
}

const noHold: ConsoleAutomationHold = {
  resizeLocked: false,
  blockInput: false,
};

/**
 * The single source of what a session's viewer may do, from the capabilities
 * the session holds (the browser asked for them and web granted them at
 * admission) and what an automation holds on the machine right now.
 *
 * `control` lets keyboard, pointer and desktop-resize messages pass,
 * `clipboard` lets client cut text pass and keeps the extended clipboard
 * pseudo-encoding in SetEncodings. A leased machine locks the resize, and
 * with `viewerInput: 'block'` it drops key and pointer input as well, which
 * the filter does for a policy without `control`, and text for the guest's
 * clipboard. The viewer still reads the clipboard and stays in its protocol,
 * so writing works again after the lease.
 */
export const consolePolicyOf = (
  granted: ConsoleCapabilities,
  hold: ConsoleAutomationHold = noHold,
): ConsolePolicy => ({
  control: granted.control && !hold.blockInput,
  clipboard: granted.clipboard,
  resizeLocked: hold.resizeLocked,
  clipboardLocked: hold.blockInput,
});

/** The capabilities a policy actually gives the viewer, as the browser is told. */
export const capabilitiesOfPolicy = (
  policy: ConsolePolicy,
): ConsoleCapabilities => ({
  control: policy.control,
  clipboard: policy.clipboard,
});

/** Whether everything `wanted` asks for is also in `held`. */
export const isWithin = (
  wanted: ConsoleCapabilities,
  held: ConsoleCapabilities,
): boolean =>
  (!wanted.control || held.control) && (!wanted.clipboard || held.clipboard);
