import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientPixelFormat } from "./client";
import { encoding } from "./constants";
import { VideoRate, videoQualityOf } from "./video-limits";

const format = { ...clientPixelFormat, redShift: 0, blueShift: 16 };
const video = [encoding.h264, encoding.tight];
const quality = (level: number) => encoding.qualityLevel0 + level;

describe("videoQualityOf", () => {
  it("follows the quality level, and takes the highest for no video", () => {
    const of = (...encodings: number[]) =>
      videoQualityOf([...video, ...encodings], format);
    assert.equal(of(quality(0)), 36);
    assert.equal(of(quality(8)), 20);
    assert.equal(of(), 24);
    assert.equal(of(quality(9)), null);
  });

  it("is null for a viewer that cannot take it", () => {
    assert.equal(videoQualityOf([encoding.tight], format), null);
    assert.equal(videoQualityOf([encoding.h264], format), null);
    assert.equal(videoQualityOf(video, null), null);
    assert.equal(videoQualityOf(video, clientPixelFormat), null);
  });
});

describe("VideoRate", () => {
  /** Pictures of `bytes` over a connection of so many kbit/s, drawn in 10 ms. */
  const after = (kbit: number, bytes: (rate: number) => number, count = 60) => {
    const rate = new VideoRate();
    for (let index = 0; index < count; index++) {
      const size = bytes(rate.kbit);
      rate.measured(size, (size * 8) / kbit + 10);
    }
    return rate.kbit;
  };
  // A busy picture fills a fifteenth of a second.
  const busy = (rate: number) => (rate * 1000) / 8 / 15;

  it("settles below what a slow connection carries", () => {
    for (const kbit of [1_500, 5_000, 10_000]) {
      const rate = after(kbit, busy);
      assert.ok(rate > kbit * 0.5 && rate <= kbit * 1.8, `${kbit}: ${rate}`);
    }
  });

  it("goes up to its limit on a fast one", () => {
    assert.equal(after(200_000, busy), 30_000);
  });

  it("learns nothing from small updates", () => {
    assert.equal(
      after(100, () => 2_000),
      new VideoRate().kbit,
    );
  });
});
