import { test, vi, type TestContext } from "vitest";
import assert from "node:assert/strict";
import type { AdbService } from "../adb/adb.service";
import type { ScrcpyService } from "../scrcpy/scrcpy.service";
import type { SidecarConfigService } from "../shared/sidecar-config.service";
import {
  fitDisplayScript,
  readDisplayScript,
  restoreDisplayScript,
} from "./device-display-size";
import { fitDisplay } from "./display-fit";
import type { DisplaySessionService } from "./display-session.service";
import { DisplaySizeService } from "./display-size.service";
import type { DisplaySession } from "./display.types";

const udid = "127.0.0.1:5555";
const phone = { width: 1080, height: 2340, dpi: 420 };
const wide = { width: 1400, height: 900, pixelRatio: 1 };
const narrow = { width: 400, height: 800, pixelRatio: 2 };
const main = { id: "main", udid } as DisplaySession;
const virtual = {
  id: "virtual",
  udid,
  newDisplay: { width: 1920, height: 1080, dpi: 240 },
} as DisplaySession;

const createWorld = (externalAdbEnabled = false) => {
  const scripts: string[] = [];
  const resized: unknown[] = [];
  const service = new DisplaySizeService(
    {
      shell: async (_udid: string, [script]: string[]) => {
        if (script !== readDisplayScript) scripts.push(script!);
        return {
          stdout: "Physical size: 1080x2340\nPhysical density: 420\n0\n",
        };
      },
    } as unknown as AdbService,
    {
      resizeDisplay: async (_id: string, size: unknown) => {
        resized.push(size);
      },
    } as unknown as ScrcpyService,
    { find: () => virtual } as unknown as DisplaySessionService,
    { externalAdbEnabled } as SidecarConfigService,
  );
  return { service, scripts, resized };
};

const fitted = (area: typeof wide) =>
  fitDisplayScript(fitDisplay(area, phone, "free"));

/** Lets the changes that a timer or a closed connection started finish. */
const settled = async () => {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
};

const withTimers = (t: TestContext) =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

test("the last viewer to change decides, and one that leaves hands over to the other", async () => {
  const { service, scripts } = createWorld();
  const first = new AbortController();
  const second = new AbortController();
  await service.fit(main, wide, first.signal);
  await service.fit(main, narrow, second.signal);
  second.abort();
  await settled();
  assert.deepEqual(scripts, [fitted(wide), fitted(narrow), fitted(wide)]);
});

test("the same window does not resize the device again", async () => {
  const { service, scripts } = createWorld();
  const viewer = new AbortController();
  await service.fit(main, wide, viewer.signal);
  await service.fit(main, { ...wide }, viewer.signal);
  assert.deepEqual(scripts, [fitted(wide)]);
});

test("the device returns to its size when a viewer stops, and a while after one leaves", async (t) => {
  withTimers(t);
  const { service, scripts } = createWorld();
  const viewer = new AbortController();
  await service.fit(main, wide, viewer.signal);
  await service.fit(main, null, viewer.signal);
  assert.deepEqual(scripts, [fitted(wide), restoreDisplayScript]);

  await service.fit(main, wide, viewer.signal);
  viewer.abort();
  vi.advanceTimersByTime(29_000);
  await settled();
  assert.equal(scripts.length, 3);
  vi.advanceTimersByTime(1_000);
  await settled();
  assert.equal(scripts.at(-1), restoreDisplayScript);
  assert.equal(scripts.length, 4);
});

test("a viewer that returns in time keeps the size", async (t) => {
  withTimers(t);
  const { service, scripts } = createWorld();
  const viewer = new AbortController();
  await service.fit(main, wide, viewer.signal);
  viewer.abort();
  await service.fit(main, wide, new AbortController().signal);
  vi.advanceTimersByTime(60_000);
  await settled();
  // It is applied again, in case the device was replaced in the meantime.
  assert.deepEqual(scripts, [fitted(wide), fitted(wide)]);
});

test("a workflow keeps the device at its own size until it ends", async () => {
  const { service, scripts } = createWorld();
  const viewer = new AbortController();
  await service.fit(main, wide, viewer.signal);
  await service.hold(udid, "run-1");
  await service.hold(udid, "run-1");
  await service.hold(udid, "run-2");
  await service.fit(main, narrow, viewer.signal);
  await service.releaseHold(udid, "run-1");
  assert.deepEqual(scripts, [fitted(wide), restoreDisplayScript]);
  await service.releaseHold(udid, "run-2");
  assert.equal(scripts.at(-1), fitted(narrow));
});

test("a hold that is not renewed ends by itself", async (t) => {
  withTimers(t);
  const { service, scripts } = createWorld();
  await service.fit(main, wide, new AbortController().signal);
  await service.hold(udid, "run-1");
  vi.advanceTimersByTime(180_000);
  await settled();
  assert.deepEqual(scripts, [fitted(wide), restoreDisplayScript, fitted(wide)]);
});

test("a virtual display is resized over the stream control", async () => {
  const { service, scripts, resized } = createWorld(true);
  const viewer = new AbortController();
  // It has its own size already.
  await service.fit(virtual, null, viewer.signal);
  await service.fit(virtual, wide, viewer.signal);
  await service.fit(virtual, null, viewer.signal);
  assert.deepEqual(resized, [
    fitDisplay(wide, virtual.newDisplay!, "fixed"),
    virtual.newDisplay,
  ]);
  assert.deepEqual(scripts, []);
});

test("the screen of a connected phone is never resized", async () => {
  const { service, scripts } = createWorld(true);
  const { signal } = new AbortController();
  await assert.rejects(service.fit(main, wide, signal), /keeps its own size/);
  await service.fit(main, null, signal);
  assert.deepEqual(scripts, []);
});
