import { test } from "vitest";
import assert from "node:assert/strict";
import {
  parseSidecarEnvironment,
  readSharedSecretFile,
  sharedSecretFileCandidates,
} from "./sidecar-config.service";

test("display configuration accepts bounded defaults and explicit authentication override", () => {
  const parsed = parseSidecarEnvironment({
    PORT: "8000",
    DISPLAY_SESSION_MAX_ACTIVE: "64",
    DISPLAY_WEBRTC_UDP_PORT: "40000",
    DISPLAY_SIDECAR_ALLOW_UNAUTHENTICATED_INTERNAL_API: "true",
    SCRCPY_VIDEO_ENCODER: "c2.android.avc.encoder",
  });
  assert.equal(parsed.PORT, 8000);
  assert.equal(parsed.DISPLAY_SESSION_MAX_ACTIVE, 64);
  assert.equal(
    parsed.DISPLAY_SIDECAR_ALLOW_UNAUTHENTICATED_INTERNAL_API,
    "true",
  );
  assert.equal(parsed.SCRCPY_VIDEO_ENCODER, "c2.android.avc.encoder");
});

test("display configuration rejects invalid capacity and ports", () => {
  assert.throws(() =>
    parseSidecarEnvironment({ DISPLAY_SESSION_MAX_ACTIVE: "0" }),
  );
  assert.throws(() =>
    parseSidecarEnvironment({ DISPLAY_WEBRTC_UDP_PORT: "65536" }),
  );
  assert.throws(() =>
    parseSidecarEnvironment({ SCRCPY_VIDEO_ENCODER: "encoder; reboot" }),
  );
  assert.equal(
    parseSidecarEnvironment({ SCRCPY_VIDEO_ENCODER: "" }).SCRCPY_VIDEO_ENCODER,
    undefined,
  );
});

test("display sidecar prefers the group-readable shared secret copy", () => {
  assert.deepEqual(sharedSecretFileCandidates(false, undefined).slice(1, 3), [
    "/app/secrets/display-sidecar-secret",
    "/app/secrets/rebroid-shared-secret",
  ]);
  assert.equal(sharedSecretFileCandidates(false, "/custom")[0], "/custom");
  assert.deepEqual(sharedSecretFileCandidates(true, undefined), [
    "/run/rebroid-external-adb/broker-secret",
  ]);
});

test("shared secret lookup skips an existing but unreadable candidate", () => {
  const files = new Map<string, string | Error>([
    ["/root-only", Object.assign(new Error("denied"), { code: "EACCES" })],
    ["/readable", "fixture-secret\n"],
  ]);
  const read = (path: string) => {
    const value = files.get(path);
    if (value instanceof Error) throw value;
    if (value === undefined) throw new Error("missing");
    return value;
  };
  const exists = (path: string) => files.has(path);

  assert.equal(
    readSharedSecretFile(
      [undefined, "/missing", "/root-only", "/readable"],
      read,
      exists,
    ),
    "fixture-secret",
  );
  assert.equal(readSharedSecretFile(["/root-only"], read, exists), "");
});

test("shared secret lookup keeps an empty readable file while it is published", () => {
  const read = (path: string) => (path === "/empty" ? "" : "later-secret");
  assert.equal(
    readSharedSecretFile(["/empty", "/other"], read, () => true),
    "",
  );
});
