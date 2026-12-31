import { test } from "vitest";
import assert from "node:assert/strict";
import { fitDisplay } from "./display-fit";

const phone = { width: 1080, height: 2340, dpi: 420 };
const pixelsOf = ({ width, height }: { width: number; height: number }) =>
  width * height;

test("a device gets the shape and the scale of the viewer's window", () => {
  const wide = fitDisplay(
    { width: 1400, height: 900, pixelRatio: 1 },
    phone,
    "free",
  );
  // One Android unit per CSS pixel gives a tablet layout in a wide window.
  assert.deepEqual(wide, { width: 1400, height: 896, dpi: 160 });
  const narrow = fitDisplay(
    { width: 400, height: 800, pixelRatio: 2 },
    phone,
    "free",
  );
  assert.deepEqual(narrow, { width: 800, height: 1600, dpi: 320 });
});

test("a fitted display never has more pixels than the configured one", () => {
  for (const density of ["free", "fixed"] as const) {
    const fitted = fitDisplay(
      { width: 2560, height: 1440, pixelRatio: 2 },
      phone,
      density,
    );
    assert.ok(pixelsOf(fitted) <= pixelsOf(phone));
    assert.ok(Math.max(fitted.width, fitted.height) <= 2560);
  }
});

test("a device stays within twice its configured size, which Android enforces", () => {
  const fitted = fitDisplay(
    { width: 3000, height: 300, pixelRatio: 1 },
    { width: 720, height: 1280, dpi: 320 },
    "free",
  );
  assert.ok(fitted.width <= 1440);
  assert.ok(fitted.dpi >= 120);
});

test("a virtual display keeps its density", () => {
  const configured = { width: 1920, height: 1080, dpi: 240 };
  assert.deepEqual(
    fitDisplay({ width: 800, height: 600, pixelRatio: 1 }, configured, "fixed"),
    { width: 1200, height: 896, dpi: 240 },
  );
});

test("a tiny window still gives a display that Android accepts", () => {
  const fitted = fitDisplay(
    { width: 40, height: 40, pixelRatio: 1 },
    phone,
    "free",
  );
  assert.deepEqual([fitted.width, fitted.height], [240, 240]);
});
