import { test } from "vitest";
import assert from "node:assert/strict";
import {
  DisplayWebrtcIceHostResolver,
  type IceHostFamilyLookup,
} from "./display-webrtc-ice-host";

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
