import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UpdatePace, updatePaceLimits } from "./update-pace";

const { leadMs, overdueMs } = updatePaceLimits;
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

  it("does not wait for answers while the pictures are small for the connection", () => {
    const pace = measured(1_000);
    for (let index = 0; index < 4; index++) {
      pace.sent(10 + index, 2_000, 1_000 + index * 30);
      assert.equal(pace.waitMs(1_000 + index * 30), 0);
    }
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

  it("stops when an answer is overdue, until it comes", () => {
    const pace = measured(1_000);
    pace.sent(3, 1_000, 1_000);
    const due = 1_000 + 1 + roundTripMs + overdueMs;
    assert.equal(pace.waitMs(due - 1), 0);
    assert.equal(pace.waitMs(due + 1), null);
    pace.arrived(3, due + 500);
    assert.equal(pace.waitMs(due + 500), 0);
  });

  it("learns of a connection that became slower", () => {
    const pace = measured(1_000);
    for (let index = 0; index < 8; index++) {
      const at = 1_000 + index * 2_000;
      pace.sent(10 + index, 100_000, at);
      pace.arrived(10 + index, at + roundTripMs + 1_000);
    }
    pace.sent(30, 100_000, 30_000);
    const waitMs = pace.waitMs(30_000);
    assert.ok(waitMs !== null && waitMs > 700, `waits ${waitMs} ms`);
  });

  it("takes an answer for every update before it, and ignores unknown ones", () => {
    const pace = measured(500);
    pace.sent(3, 100_000, 1_000);
    pace.sent(4, 100_000, 1_010);
    pace.arrived(99, 1_020);
    assert.notEqual(pace.waitMs(1_020), 0);
    pace.arrived(4, 1_500);
    assert.equal(pace.waitMs(1_500), 0);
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
