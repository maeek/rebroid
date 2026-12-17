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
 * web granted it.
 *
 * Every console is view-only for now: keyboard, pointer, clipboard and resize
 * messages are dropped whatever was granted. Enabling them is a change to
 * this function only.
 */
export const consolePolicyOf = (
  granted: ConsoleCapabilities,
): ConsolePolicy => {
  void granted;
  return { control: false, clipboard: false, resizeLocked: true };
};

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
