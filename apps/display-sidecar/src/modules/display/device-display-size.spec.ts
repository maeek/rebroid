import { test } from "vitest";
import assert from "node:assert/strict";
import {
  fitDisplayScript,
  parseConfiguredDisplay,
  restoreDisplayScript,
} from "./device-display-size";

test("the configured size is read without the override of a viewer", () => {
  assert.deepEqual(
    parseConfiguredDisplay(
      [
        "Physical size: 1080x2340",
        "Override size: 1400x896",
        "Physical density: 420",
        "Override density: 160",
        "0",
      ].join("\n"),
    ),
    { width: 1080, height: 2340, dpi: 420, turned: false },
  );
});

test("a turned device reports its size as it is shown", () => {
  assert.deepEqual(
    parseConfiguredDisplay(
      "Physical size: 1080x2340\r\nPhysical density: 420\r\n1\r\n",
    ),
    { width: 2340, height: 1080, dpi: 420, turned: true },
  );
});

test("an answer without a size is not a size", () => {
  assert.equal(
    parseConfiguredDisplay("cmd: Can't find service: window\nnull"),
    undefined,
  );
  assert.equal(
    parseConfiguredDisplay("Physical size: 0x0\nPhysical density: 0\n0"),
    undefined,
  );
});

test("a fitted device is marked before it changes, and only a marked one is restored", () => {
  assert.equal(
    fitDisplayScript({ width: 1400, height: 896, dpi: 160 }),
    "settings put global rebroid_fitted_display 1 && wm size 1400x896 && wm density 160",
  );
  assert.match(
    restoreDisplayScript,
    /^if \[ "\$\(settings get global rebroid_fitted_display\)" = 1 \]; then wm size reset && wm density reset/,
  );
});
