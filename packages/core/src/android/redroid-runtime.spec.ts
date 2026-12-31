import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import {
  applyRedroidDefaultContainerArgs,
  applyRedroidDisplayContainerArgs,
  getRedroidDisplayDimensionsFromArgs,
  isRedroidImageName,
  parseCommandLine,
  redroidDefaultContainerArgs,
  resolveRuntimeImageMetadata,
  runtimeImageLabelKeys,
  stripManagedRedroidGpuArgs,
} from "./redroid-runtime";

describe("redroid runtime", () => {
  it("detects redroid images", () => {
    assert.equal(isRedroidImageName("redroid"), true);
    assert.equal(isRedroidImageName("redroid/redroid:14.0.0-latest"), true);
    assert.equal(isRedroidImageName("example/redroid:latest"), true);
    assert.equal(isRedroidImageName("ghcr.io/example/android"), false);
  });

  it("keeps managed GPU flags out of Redroid configuration and preserves other argument values", () => {
    const input =
      'androidboot.redroid_gpu_mode=guest ro.boot.redroid_gpu_mode=host androidboot.redroid_gpu_node=/dev/dri/renderD128 ro.boot.redroid_gpu_node=/dev/dri/renderD129 name="My device"';
    const editable = stripManagedRedroidGpuArgs(input);
    assert.deepEqual(parseCommandLine(editable), ["name=My device"]);
    const configured = applyRedroidDefaultContainerArgs(
      "redroid/redroid:16",
      input,
    );
    assert.deepEqual(parseCommandLine(configured), [
      ...redroidDefaultContainerArgs,
      "name=My device",
    ]);
    assert.equal(
      applyRedroidDefaultContainerArgs("registry/worker:latest", input),
      input,
    );
  });

  it("applies display defaults when missing", () => {
    const value = applyRedroidDisplayContainerArgs(
      "redroid/redroid:14.0.0-latest",
      "phone-21-9",
      "",
      undefined,
    );
    assert.ok(value?.includes("androidboot.redroid_width=1080"));
    assert.ok(value?.includes("androidboot.redroid_height=2520"));
  });

  it("resolves Google Play images without signature spoofing", () => {
    const resolved = resolveRuntimeImageMetadata({
      image: "local/redroid-gapps:14",
      labels: {
        [runtimeImageLabelKeys.runtimeKind]: "redroid",
        [runtimeImageLabelKeys.androidVersion]: "14",
        [runtimeImageLabelKeys.architecture]: "amd64",
        [runtimeImageLabelKeys.gmsMode]: "gapps",
        [runtimeImageLabelKeys.signatureSpoofing]: "not_applicable",
      },
    });

    assert.equal(resolved.metadata.gmsMode, "gapps");
    assert.equal(resolved.metadata.signatureSpoofing, "not_applicable");
  });

  it("parses redroid display dimensions", () => {
    assert.deepEqual(
      getRedroidDisplayDimensionsFromArgs(
        "androidboot.redroid_width=900 androidboot.redroid_height=1800",
      ),
      { width: 900, height: 1800, aspectRatio: 0.5 },
    );
  });

  it("preserves user args and applies explicit display overrides first", () => {
    const value = applyRedroidDisplayContainerArgs(
      "redroid/redroid:14.0.0-latest",
      "phone-21-9",
      'androidboot.redroid_width=640 "androidboot.redroid_height=360"',
      { width: 800, height: 600, dpi: 480, fps: 90 },
    );
    assert.ok(
      value?.includes("androidboot.redroid_width=640"),
      "user width should win",
    );
    assert.ok(
      value?.includes("androidboot.redroid_height=360"),
      "user height should win",
    );
    assert.ok(
      value?.includes("androidboot.redroid_dpi=480"),
      "default from display config should apply",
    );
    assert.ok(value?.includes("androidboot.redroid_fps=90"));
  });
});
