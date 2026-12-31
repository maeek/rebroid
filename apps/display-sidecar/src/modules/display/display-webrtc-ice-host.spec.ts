import { test } from "vitest";
import assert from "node:assert/strict";
import {
  DisplayWebrtcIceHostResolver,
  type IceHostFamilyLookup,
} from "./display-webrtc-ice-host";

const never = () => new Promise<string[]>(() => undefined);

test("IP literals skip DNS", async () => {
  const resolver = new DisplayWebrtcIceHostResolver(() => {
    throw new Error("unexpected lookup");
  });
  assert.deepEqual(await resolver.resolve("10.20.0.4"), ["10.20.0.4"]);
  assert.deepEqual(await resolver.resolve("::1"), ["::1"]);
});

test("a family that never answers does not hold up the other", async () => {
  const resolver = new DisplayWebrtcIceHostResolver(async (_host, family) =>
    family === 4 ? ["10.20.0.4"] : never(),
  );
  const started = performance.now();
  assert.deepEqual(await resolver.resolve("console.internal"), ["10.20.0.4"]);
  assert.ok(performance.now() - started < 1_000);
});

test("both families contribute addresses when they answer", async () => {
  const resolver = new DisplayWebrtcIceHostResolver(async (_host, family) =>
    family === 4 ? ["10.20.0.4"] : ["fd00::4"],
  );
  assert.deepEqual(await resolver.resolve("console.internal"), [
    "10.20.0.4",
    "fd00::4",
  ]);
});

test("answers are reused until they expire", async () => {
  let now = 0;
  let lookups = 0;
  const lookup: IceHostFamilyLookup = async (_host, family) => {
    lookups += 1;
    return family === 4 ? ["10.20.0.4"] : [];
  };
  const resolver = new DisplayWebrtcIceHostResolver(lookup, () => now);
  await resolver.resolve("console.internal");
  await resolver.resolve("console.internal");
  assert.equal(lookups, 2);
  now = 61_000;
  await resolver.resolve("console.internal");
  assert.equal(lookups, 4);
});

test("a failed lookup rejects and is not cached", async () => {
  let fail = true;
  const resolver = new DisplayWebrtcIceHostResolver(async (_host, family) => {
    if (fail) throw new Error("ENOTFOUND");
    return family === 4 ? ["10.20.0.4"] : [];
  });
  await assert.rejects(resolver.resolve("console.internal"), /did not resolve/);
  fail = false;
  assert.deepEqual(await resolver.resolve("console.internal"), ["10.20.0.4"]);
});
