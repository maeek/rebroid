import type { ConfiguredDisplay } from "./display-fit";

/**
 * Set on the device before Rebroid changes its size. Android keeps an override
 * over a restart, so this tells one that a viewer left behind from one that a
 * person made in a terminal or a workflow.
 */
const FITTED_SETTING = "rebroid_fitted_display";

export const readDisplayScript =
  "wm size; wm density; settings get system user_rotation";

export const fitDisplayScript = ({ width, height, dpi }: ConfiguredDisplay) =>
  [
    `settings put global ${FITTED_SETTING} 1`,
    `wm size ${width}x${height}`,
    `wm density ${dpi}`,
  ].join(" && ");

/** Returns a device to its configured size, if a viewer changed it. */
export const restoreDisplayScript = `if [ "$(settings get global ${FITTED_SETTING})" = 1 ]; then wm size reset && wm density reset && settings delete global ${FITTED_SETTING}; fi`;

/** The configured size from {@link readDisplayScript}, as the screen is turned now. */
export function parseConfiguredDisplay(
  output: string,
): (ConfiguredDisplay & { turned: boolean }) | undefined {
  const size = /Physical size: (\d+)x(\d+)/.exec(output);
  const density = /Physical density: (\d+)/.exec(output);
  if (!size || !density) return undefined;
  const width = Number(size[1]);
  const height = Number(size[2]);
  const dpi = Number(density[1]);
  if (!width || !height || !dpi) return undefined;
  const rotation = Number(output.trim().split(/\r?\n/).at(-1));
  const turned = rotation === 1 || rotation === 3;
  return {
    width: turned ? height : width,
    height: turned ? width : height,
    dpi,
    turned,
  };
}
