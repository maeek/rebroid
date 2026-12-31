import assert from "node:assert/strict";
import { test } from "vitest";
import { buildScrcpyServerOptions } from "./scrcpy-server-options";

test("scrcpy server options preserve the protocol flags of the stream", () => {
  const stream = {
    audio: false,
    bitrate: 8_000_000,
    codec: "h264",
    displayId: 0,
    iFrameInterval: 1,
    maxFps: 60,
    maxSize: 1280,
  } as const;
  const settings = {
    version: "5.0.1",
    controlEnabled: false,
  };
  const standard = buildScrcpyServerOptions(stream, "a1", settings);
  assert.ok(standard.includes("send_dummy_byte=true"));
  assert.ok(standard.includes("display_id=0"));
  assert.ok(standard.includes("control=false"));
  assert.ok(standard.includes("tunnel_forward=true"));
  assert.ok(standard.includes("clipboard_autosync=false"));
  assert.ok(standard.includes("cleanup=true"));
  for (const option of ["keep_active", "power_on"]) {
    assert.ok(standard.includes(`${option}=true`));
  }
  const passive = buildScrcpyServerOptions(stream, "a1", {
    ...settings,
    passive: true,
  });
  for (const option of ["keep_active", "power_on", "clipboard_autosync"]) {
    assert.ok(passive.includes(`${option}=false`));
  }
  assert.ok(passive.includes("control=false"));
  assert.ok(passive.includes("tunnel_forward=true"));
  assert.ok(
    standard.includes(
      "video_codec_options=i-frame-interval:int=1,max-bframes:int=0",
    ),
  );

  const external = buildScrcpyServerOptions(
    { ...stream, constrainedBaseline: true },
    "a1",
    settings,
  );
  assert.deepEqual(
    external.filter((option) => option.startsWith("video_codec_options=")),
    [
      "video_codec_options=i-frame-interval:int=1,max-bframes:int=0,profile:int=65536",
    ],
  );

  const virtual = buildScrcpyServerOptions(
    { ...stream, newDisplay: { width: 800, height: 600, dpi: 160 } },
    "a1",
    { ...settings, controlEnabled: true },
  );
  assert.ok(virtual.includes("new_display=800x600/160"));
  assert.ok(virtual.includes("flex_display=true"));
  assert.ok(!virtual.includes("vd_desktop_mode=true"));
  assert.ok(virtual.includes("control=true"));
  assert.ok(!virtual.includes("display_id=0"));
  const desktop = buildScrcpyServerOptions(
    {
      ...stream,
      newDisplay: { width: 800, height: 600, dpi: 160, desktopMode: true },
    },
    "a1",
    settings,
  );
  assert.ok(desktop.includes("vd_desktop_mode=true"));
  assert.ok(!standard.includes("flex_display=true"));
});
