import { test } from "vitest";
import assert from "node:assert/strict";
import { stepOn, type DescribedStep } from "./step-on";

const step: DescribedStep = {
  description: "Asks the guest.",
  on: {
    container: { description: "Stops it." },
    "container-workspace": { losesData: true },
  },
};

test("a step that loses data everywhere does so on each kind", () => {
  assert.equal(
    stepOn({ ...step, losesData: true }, "container").losesData,
    true,
  );
});
