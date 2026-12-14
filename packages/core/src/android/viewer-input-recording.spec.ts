import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  createRecordedGestureTracker,
  isRecordedViewerInput,
  type RecordedPointerSample,
  type RecordedViewerInput,
} from "./viewer-input-recording";

const sample = (
  eventType: RecordedPointerSample["eventType"],
  x: number,
  y: number,
  at: number,
  pointerId = 1,
): RecordedPointerSample => ({
  pointerId,
  eventType,
  x,
  y,
  videoWidth: 1000,
  videoHeight: 2000,
  at,
});

const record = (samples: RecordedPointerSample[]) => {
  const inputs: RecordedViewerInput[] = [];
  const tracker = createRecordedGestureTracker((input) => inputs.push(input));
  for (const item of samples) tracker.pointer(item);
  return inputs;
};

describe("recorded gestures", () => {
  it("records a short press as a tap in screen fractions", () => {
    assert.deepEqual(
      record([sample("down", 50, 100, 0), sample("up", 55, 104, 120)]),
      [{ kind: "tap", point: { x: 0.05, y: 0.05 } }],
    );
  });

  it("records a held press as a swipe that ends where it started", () => {
    assert.deepEqual(
      record([sample("down", 500, 1000, 0), sample("up", 500, 1000, 900)]),
      [
        {
          kind: "swipe",
          start: { x: 0.5, y: 0.5 },
          end: { x: 0.5, y: 0.5 },
          durationMs: 900,
        },
      ],
    );
  });

  it("records a drag as a swipe with its time", () => {
    assert.deepEqual(
      record([
        sample("down", 500, 1600, 0),
        sample("move", 500, 900, 100),
        sample("up", 500, 400, 240),
      ]),
      [
        {
          kind: "swipe",
          start: { x: 0.5, y: 0.8 },
          end: { x: 0.5, y: 0.2 },
          durationMs: 240,
        },
      ],
    );
  });

  it("leaves out canceled and multi-finger gestures", () => {
    assert.deepEqual(
      record([
        sample("down", 10, 10, 0),
        sample("cancel", 10, 10, 50),
        sample("down", 100, 100, 100, 1),
        sample("down", 300, 300, 110, 2),
        sample("up", 300, 300, 150, 2),
        sample("up", 100, 100, 160, 1),
      ]),
      [],
    );
  });

  it("accepts only well-formed recorded input", () => {
    assert.equal(
      isRecordedViewerInput({ kind: "tap", point: { x: 0.2, y: 0.4 } }),
      true,
    );
    assert.equal(
      isRecordedViewerInput({ kind: "command", command: "home" }),
      true,
    );
    assert.equal(
      isRecordedViewerInput({ kind: "tap", point: { x: 2, y: 0.4 } }),
      false,
    );
    assert.equal(
      isRecordedViewerInput({ kind: "command", command: "rm" }),
      false,
    );
  });
});
