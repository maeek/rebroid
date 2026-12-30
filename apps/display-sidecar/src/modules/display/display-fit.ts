import type { ViewerArea } from "./display.types";

/** The size a display has when no viewer fits it to its window. */
export interface ConfiguredDisplay {
  width: number;
  height: number;
  dpi: number;
}

/** Android lays out at this density as many units as a page has CSS pixels. */
const BASELINE_DPI = 160;
/** Small enough for a phone layout, and above the 200 pixels that `wm size` enforces. */
const MIN_EDGE = 240;
/** The longest edge that the software H.264 encoder of Android takes. */
const MAX_ENCODER_EDGE = 2560;
/** Rounds sizes, so the encoder does not scale the picture to its own blocks. */
const EDGE_STEP = 8;
/** Coarse steps keep the density, and with it the running apps, steady while a window is dragged. */
const DPI_STEP = 20;
const DPI_RANGE = { min: 120, max: 640 };

const edge = (value: number) =>
  Math.max(MIN_EDGE, Math.floor(value / EDGE_STEP) * EDGE_STEP);

/**
 * The size that fills a viewer's window. The configured size stays the budget:
 * a fitted display never has more pixels, so it costs no more to render,
 * encode and send.
 *
 * With `density: "free"` the content gets the size that a page has in the same
 * window, so a narrow window shows the phone layout and a wide one the layout
 * of a tablet. With `density: "fixed"` it keeps the density it started with.
 */
export function fitDisplay(
  area: ViewerArea,
  configured: ConfiguredDisplay,
  density: "free" | "fixed",
): ConfiguredDisplay {
  const { width, height, pixelRatio } = area;
  const wanted =
    density === "free" ? pixelRatio : configured.dpi / BASELINE_DPI;
  const longest = Math.max(
    configured.width,
    configured.height,
    MAX_ENCODER_EDGE,
  );
  const scale = Math.min(
    wanted,
    Math.sqrt((configured.width * configured.height) / (width * height)),
    longest / Math.max(width, height),
    // Android refuses more than twice the configured size.
    ...(density === "free"
      ? [(2 * configured.width) / width, (2 * configured.height) / height]
      : []),
  );
  if (density === "fixed") {
    return {
      width: edge(width * scale),
      height: edge(height * scale),
      dpi: configured.dpi,
    };
  }
  const steps = Math.floor((scale * BASELINE_DPI) / DPI_STEP) * DPI_STEP;
  const dpi = Math.min(DPI_RANGE.max, Math.max(DPI_RANGE.min, steps));
  // Below the lowest density the content gets larger instead of the picture.
  const pixels = Math.min(scale, dpi / BASELINE_DPI);
  return { width: edge(width * pixels), height: edge(height * pixels), dpi };
}
