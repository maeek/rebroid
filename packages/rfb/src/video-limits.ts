import { encoding } from "./constants";
import type { PixelFormat } from "./messages";

/** The quality level that stands for exact pixels, so without video. */
const exactQuality = 9;
const defaultQuality = 6;

const qualityOf = (encodings: readonly number[]) => {
  const level = encodings.find(
    (value) =>
      value >= encoding.qualityLevel0 && value <= encoding.qualityLevel0 + 9,
  );
  return level === undefined ? defaultQuality : level - encoding.qualityLevel0;
};

/** x264's quality for what a viewer lists (lower is better), or null when it wants no video. */
export const videoQualityOf = (
  encodings: readonly number[],
  format: PixelFormat | null,
): number | null => {
  // Exact pixels come beside the video in Tight, as noVNC takes them.
  const isKnown =
    format?.bitsPerPixel === 32 &&
    !format.bigEndian &&
    format.trueColour &&
    format.redShift === 0 &&
    format.greenShift === 8 &&
    format.blueShift === 16;
  const quality = qualityOf(encodings);
  const { h264, tight } = encoding;
  if (!isKnown || ![h264, tight].every((each) => encodings.includes(each)))
    return null;
  return quality >= exactQuality ? null : 36 - 2 * quality;
};

const kbitRange = { min: 500, start: 12_000, max: 30_000 } as const;
/** The answer to less than this says more about the round trip than about the bandwidth. */
const measurableBytes = 8 * 1024;
/** What a viewer may need to draw a picture, on top of what it took to arrive. */
const drawMs = 30;

/**
 * How much video the way to a viewer carries. It starts with a guess, goes down
 * to what a picture that came late shows, and up while they come early.
 */
export class VideoRate {
  kbit: number = kbitRange.start;

  /** A viewer had these bytes this long after the connection began to carry them. */
  measured(bytes: number, ms: number) {
    if (bytes < measurableBytes) return;
    const carryMs = Math.max(1, ms - drawMs);
    const expectedMs = (bytes * 8) / this.kbit;
    if (carryMs > expectedMs)
      this.#set(Math.max(((bytes * 8) / carryMs) * 0.9, this.kbit * 0.6));
    else if (carryMs < expectedMs / 2) this.#set(this.kbit * 1.15);
  }

  #set(kbit: number) {
    const { min, max } = kbitRange;
    this.kbit = Math.round(Math.min(max, Math.max(min, kbit)));
  }
}
