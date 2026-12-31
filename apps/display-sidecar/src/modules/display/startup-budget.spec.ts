import { test } from "vitest";
import assert from "node:assert/strict";
import { coldBootstrapTimeoutMs } from "../scrcpy/scrcpy-source-stream";
import {
  displayBootWaitMs,
  viewerStartupBudgetMs,
} from "./viewer/src/startup-budget";

test("the viewer outlasts the sidecar's boot wait and a cold capture start", () => {
  assert.ok(viewerStartupBudgetMs > displayBootWaitMs + coldBootstrapTimeoutMs);
});
