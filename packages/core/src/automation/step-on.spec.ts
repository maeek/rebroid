import assert from "node:assert/strict";
import { test } from "node:test";
import { stepOn, type DescribedStep } from "./step-on";

const step: DescribedStep = {
  description: "Asks the guest.",
  on: {
    container: { description: "Stops it." },
    "container-workspace": { losesData: true },
  },
};

test("a step is described as everywhere, but for what is different on a kind", () => {
  assert.deepEqual(stepOn(step, "virtual-machine"), {
    description: "Asks the guest.",
  });
  assert.deepEqual(stepOn(step, "container"), { description: "Stops it." });
  assert.deepEqual(stepOn(step, "container-workspace"), {
    description: "Asks the guest.",
    losesData: true,
  });
});

test("a step that loses data everywhere does so on each kind", () => {
  assert.equal(
    stepOn({ ...step, losesData: true }, "container").losesData,
    true,
  );
});
