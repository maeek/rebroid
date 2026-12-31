import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { UpdatePace, updatePaceLimits } from "./update-pace";

const { leadMs } = updatePaceLimits;
const roundTripMs = 40;

/** A pace that knows its round trip, and a connection of so many bytes a millisecond. */
const measured = (bytesPerMs: number) => {
  const pace = new UpdatePace();
  pace.sent(1, 0, 0);
  pace.arrived(1, roundTripMs);
  pace.sent(2, 100_000, 100);
  pace.arrived(2, 100 + roundTripMs + 100_000 / bytesPerMs);
  return pace;
};

describe("UpdatePace", () => {
  it("lets the first update go, and waits until the connection is known", () => {
    const pace = new UpdatePace();
    assert.equal(pace.waitMs(0), 0);
    pace.sent(1, 50_000, 0);
    assert.equal(pace.waitMs(10), null);
    pace.arrived(1, 50);
    assert.equal(pace.waitMs(50), 0);
  });

  it("asks for the next one shortly before a large one is through", () => {
    const pace = measured(500);
    pace.sent(3, 100_000, 1_000);
    assert.equal(pace.waitMs(1_000), 200 - leadMs);
    assert.equal(pace.waitMs(1_000 + 200 - leadMs), 0);
    // The one after waits for both.
    pace.sent(4, 100_000, 1_150);
    assert.equal(pace.waitMs(1_150), 250 - leadMs);
  });

  it("keeps to the rate the viewer wants, and makes up for a late one", () => {
    const pace = measured(1_000);
    pace.updatesPerSecond = 10;
    let now = 1_000;
    let sent = 0;
    for (; now < 11_000; now += 5) {
      if (pace.waitMs(now) !== 0) continue;
      pace.sent(10 + sent, 1_000, now);
      pace.arrived(10 + sent, now + 1);
      sent += 1;
    }
    assert.ok(sent >= 99 && sent <= 102, `${sent} updates in 10 s`);
  });
});
