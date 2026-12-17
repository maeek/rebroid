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
}

/**
 * The single source of what a session's viewer may do, from the capabilities
 * the session holds (the browser asked for them and web granted them at
 * admission).
 *
 * `control` lets keyboard, pointer and desktop-resize messages pass,
 * `clipboard` lets client cut text pass and keeps the extended clipboard
 * pseudo-encoding in SetEncodings. Resizing is never locked until an
 * automation can hold the resolution (ticket 13 sets `resizeLocked`).
 */
export const consolePolicyOf = (
  granted: ConsoleCapabilities,
): ConsolePolicy => ({
  control: granted.control,
  clipboard: granted.clipboard,
  resizeLocked: false,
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
