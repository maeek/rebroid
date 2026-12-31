import { test } from "vitest";
import assert from "node:assert/strict";
import { SidecarFeatureService } from "./sidecar-feature.service";
import { SidecarLogLevelService } from "./sidecar-log-level.service";

const snapshot = {
  revision: 1,
  features: [
    { key: "feature.display-virtual", effective: true },
    { key: "feature.display-webrtc", effective: true },
  ],
} satisfies Parameters<SidecarFeatureService["apply"]>[0];

test("a feature snapshot applies the orchestrator's log level to the sidecar logger", () => {
  const log = { level: "info" };
  const levels = new SidecarLogLevelService({
    httpAdapter: { getInstance: () => ({ log }) },
  } as never);
  const service = new SidecarFeatureService(undefined, levels);

  service.apply(snapshot);
  assert.equal(levels.current(), "info");

  service.apply({ ...snapshot, revision: 2, logLevel: "debug" });
  assert.equal(levels.current(), "debug");
  assert.equal(log.level, "debug");
});

test("a feature snapshot with an unknown log level is refused", () => {
  const service = new SidecarFeatureService(
    undefined,
    new SidecarLogLevelService(),
  );
  assert.throws(
    () => service.apply({ ...snapshot, logLevel: "trace" as never }),
    /log level is invalid/,
  );
});
