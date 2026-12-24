import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  aiCapabilities,
  aiCapabilityEffect,
  isDefaultAiCapability,
} from "./ai-run";

const withEffect = (effect: string) =>
  aiCapabilities.filter((uses) => aiCapabilityEffect(uses) === effect).sort();

describe("tools of the device agent", () => {
  it("gives an agent without a tool list exactly these", () => {
    assert.deepEqual(aiCapabilities.filter(isDefaultAiCapability).sort(), [
      "android.expandQuickSettings",
      "android.getSetting",
      "android.key",
      "android.launchPackage",
      "android.listPackages",
      "android.openSystemSettings",
      "android.viewerCommand",
      "flow.wait",
      "screen.swipe",
      "screen.tap",
      "screen.typeText",
      "vision.locate",
      "vision.observe",
    ]);
  });

  it("names the tools that change files or the network", () => {
    assert.deepEqual(withEffect("files"), [
      "android.deleteFile",
      "android.pushFile",
    ]);
    assert.deepEqual(
      withEffect("network"),
      aiCapabilities
        .filter((uses) => uses.startsWith("android.network."))
        .sort(),
    );
    assert.equal(aiCapabilityEffect("android.adbShell"), undefined);
  });
});
