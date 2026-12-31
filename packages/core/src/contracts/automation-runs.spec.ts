import { expect, it } from "vitest";
import { runAutomationStepsSchema } from "./automation-runs";

it("runs at most 20 steps without a stored workflow", () => {
  const accepts = (length: number) =>
    runAutomationStepsSchema.safeParse({
      ownerUserId: "owner",
      targetDeviceId: "98a530d6-a45d-466a-9cb4-c023067c4971",
      steps: Array.from({ length }, () => ({ uses: "android.tap", with: {} })),
    }).success;
  expect(accepts(20)).toBe(true);
  expect(accepts(21)).toBe(false);
});
