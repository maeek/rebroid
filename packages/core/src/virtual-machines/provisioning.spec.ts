import { test } from "vitest";
import assert from "node:assert/strict";
import { previewMachineXmlSchema } from "./provisioning";
import { accepted, type Change } from "./testing/bodies";

const text = (length: number) => "x".repeat(length);
const wrongNames: Change[] = [
  ["name", undefined],
  ["name", ""],
  ["name", " web"],
  ["name", "-web"],
  ["name", text(65)],
];
/** A recipe is any object: the orchestrator says what is wrong with it. */
const recipes: Change[] = [
  ["recipe", {}],
  ["recipe", { more: { deep: [null] } }],
];
const wrongRecipes: Change[] = [
  ["recipe", undefined],
  ["recipe", null],
  ["recipe", []],
  ["recipe", "ubuntu"],
];

test("a preview names the machine and carries its recipe as it is", () => {
  const recipe = { osPreset: "ubuntu", unknown: 1 };
  assert.deepEqual(previewMachineXmlSchema.parse({ name: "web-01", recipe }), {
    name: "web-01",
    recipe,
  });
  assert.deepEqual(
    accepted(previewMachineXmlSchema, { name: "web-01", recipe }, [
      ["name", text(64)],
      ...recipes,
      ...wrongNames,
      ...wrongRecipes,
      ["more", 1],
    ]),
    ["name", "recipe", "recipe"],
  );
});
