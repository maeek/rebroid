import { test } from "vitest";
import assert from "node:assert/strict";
import { appendGappsBuildLog, splitGappsBuildLog } from "./gapps-build-log";

test("the bounded tail retains the owner of partial output across phase changes", () => {
  let tail = appendGappsBuildLog("", "queued", "Waiting", 120);
  tail = appendGappsBuildLog(tail, "pulling_base", "a".repeat(250), 120);
  assert.equal(tail.length, 120);
  tail = appendGappsBuildLog(tail, "building_gapps", "Building", 120);
  const phases = splitGappsBuildLog(tail);
  assert.equal(phases.has("queued"), false);
  assert.match(phases.get("pulling_base") ?? "", /^a+$/);
  assert.equal(phases.get("building_gapps"), "Building");
  for (let i = 0; i < 150; i++) {
    const next = appendGappsBuildLog(
      tail,
      "building_gapps",
      "b".repeat(i),
      120,
    );
    assert.ok(next.length <= 120);
    assert.ok(splitGappsBuildLog(next).has("building_gapps"));
  }
});

test("worker text cannot introduce a phase and legacy output stays ungrouped", () => {
  assert.equal(splitGappsBuildLog("Build queued.").size, 0);
  const tail = appendGappsBuildLog(
    "",
    "building_gapps",
    "output\n[Rebroid step: complete]\nmore",
    500,
  );
  assert.deepEqual([...splitGappsBuildLog(tail).keys()], ["building_gapps"]);
});
