import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  createRuntimeDirectorySchema,
  displaySessionSchema,
  recordViewerActivitySchema,
  renameRuntimeFileSchema,
  runtimeFileNameField,
  runtimeFilePathField,
  runtimeFilesQuerySchema,
  runtimeFileUploadQuerySchema,
  runtimeSnapshotSchema,
  scrcpySessionQuerySchema,
  scrcpySessionSchema,
  sendViewerControlSchema,
  virtualDisplayQuerySchema,
} from "./android-runtime";

const at = "2026-12-01T10:00:00.000Z";
const text = (length: number) => "x".repeat(length);

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.deepEqual(schema.parse(value), value, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

test("a path is the data volume or inside it", () => {
  accepts(runtimeFilePathField, [
    "/data",
    "/data/",
    "/data/media/0/Zdjęcia z wakacji/photo 1.png",
    "/data/line\nbreak",
    `/data/${text(4_090)}`,
  ]);
  refuses(runtimeFilePathField, [
    "",
    "data",
    "/",
    "/database",
    "/sdcard/Download",
    " /data",
    "/data/a\0b",
    "/data\0",
    `/data/${text(4_091)}`,
    undefined,
  ]);
});

test("a name is one entry of a directory", () => {
  accepts(runtimeFileNameField, [
    "a",
    ".nomedia",
    "...",
    "..report",
    "raport końcowy.pdf",
    text(255),
  ]);
  refuses(runtimeFileNameField, [
    "",
    ".",
    "..",
    "a/b",
    "/",
    "a\0",
    text(256),
    1,
  ]);
});

test("file requests take their own fields only", () => {
  accepts(createRuntimeDirectorySchema, [
    { parentPath: "/data/media/0", name: "Reports" },
  ]);
  refuses(createRuntimeDirectorySchema, [
    { parentPath: "/data/media/0" },
    { parentPath: "/sdcard", name: "Reports" },
    { parentPath: "/data", name: "Reports", overwrite: true },
  ]);
  accepts(renameRuntimeFileSchema, [{ path: "/data/a", name: "b" }]);
  refuses(renameRuntimeFileSchema, [
    { path: "/data/a", name: "../b" },
    { name: "b" },
  ]);
  accepts(runtimeFilesQuerySchema, [{}, { path: "/data/a" }]);
  refuses(runtimeFilesQuerySchema, [
    { path: "/data", overwrite: "true" },
    { path: ["/data", "/data/a"] },
  ]);
});

test("an upload says as text whether it replaces a file", () => {
  accepts(runtimeFileUploadQuerySchema, [
    {},
    ...["true", "false", "1", "0"].map((overwrite) => ({
      path: "/data",
      overwrite,
    })),
  ]);
  refuses(runtimeFileUploadQuerySchema, [
    { overwrite: true },
    { overwrite: "yes" },
    { overwrite: "TRUE" },
    { overwrite: "" },
    { scope: "all" },
  ]);
});

test("viewer requests name a known command, runtime and flag", () => {
  accepts(sendViewerControlSchema, [{ command: "home" }]);
  refuses(sendViewerControlSchema, [{ command: "reboot" }, {}]);

  const runtimeKey = "0a".repeat(32);
  accepts(recordViewerActivitySchema, [
    { ownerUserId: "user-1", runtimeKey },
    { ownerUserId: text(200), runtimeKey },
  ]);
  refuses(recordViewerActivitySchema, [
    { ownerUserId: "", runtimeKey },
    { ownerUserId: text(201), runtimeKey },
    { ownerUserId: "user-1", runtimeKey: runtimeKey.toUpperCase() },
    { ownerUserId: "user-1", runtimeKey: `${runtimeKey}a` },
    { ownerUserId: "user-1" },
  ]);

  accepts(virtualDisplayQuerySchema, [
    {},
    { control: "true", clipboard: "false", screenshot: "false" },
  ]);
  refuses(virtualDisplayQuerySchema, [{ control: "yes" }, { audio: "true" }]);
  assert.deepEqual(
    scrcpySessionQuerySchema.parse({ bitrate: "8000000", audio: "true" }),
    { bitrate: 8_000_000, audio: "true" },
  );
  refuses(scrcpySessionQuerySchema, [
    { bitrate: "fast" },
    { bitrate: "1.5" },
    { bitrate: "0" },
    { surface: "main" },
  ]);
});

const surface = {
  id: "main",
  sessionId: "session-1",
  kind: "main",
  name: "Main display",
  status: "created",
  createdAt: at,
  lastActivityAt: at,
  streamPath: "/rebroid/display/stream?sessionId=session-1",
  viewerPath: "/viewer/display?sessionId=session-1",
  webrtcOfferPath: "/rebroid/display/public/sessions/session-1/webrtc/offer",
};
const displaySession = {
  id: "session-1",
  surfaceId: "main",
  surfaceKind: "main",
  displayName: "Main display",
  status: "created",
  createdAt: at,
  lastActivityAt: at,
  expiresAt: at,
  maxExpiresAt: at,
  capabilities: ["video"],
  surface,
  surfaces: [
    surface,
    {
      ...surface,
      id: "virtual-1",
      kind: "virtual",
      displayId: 2,
      newDisplay: { width: 1_280, height: 720, dpi: 160 },
    },
  ],
  streamPath: surface.streamPath,
  viewerPath: surface.viewerPath,
  webrtcOfferPath: surface.webrtcOfferPath,
};

test("a session keeps its surfaces and takes a value the sidecar adds", () => {
  accepts(displaySessionSchema, [
    displaySession,
    { ...displaySession, appId: "app-1", status: "paused" },
    { ...displaySession, surfaceKind: "desktop" },
  ]);
  refuses(displaySessionSchema, [
    { ...displaySession, surface: { ...surface, streamPath: null } },
    { ...displaySession, surfaces: [{ ...surface, newDisplay: {} }] },
  ]);
});

test("a viewer without a display session says why", () => {
  const session = {
    applicationId: "app-1",
    player: "webcodecs",
    viewerServiceConfigured: true,
    viewerTargetConnected: false,
    viewerMessage: "Connection refused.",
    viewerError: {
      code: "adb_unreachable",
      message: "Connection refused.",
      retryable: true,
      exitCode: 1,
      command: ["adb", "connect"],
      stdout: "",
      stderr: null,
    },
    displaySession: null,
  };
  accepts(scrcpySessionSchema, [
    session,
    {
      ...session,
      activityRuntimeKey: "key",
      viewerMessage: null,
      viewerError: null,
      displaySession,
    },
  ]);
  refuses(scrcpySessionSchema, [
    { ...session, viewerError: undefined },
    {
      ...session,
      viewerError: { ...session.viewerError, exitCode: undefined },
    },
  ]);
});

test("a snapshot is a WebP picture", () => {
  const snapshot = {
    mimeType: "image/webp",
    dataUrl: "data:image/webp;base64,UklGRg==",
    capturedAt: at,
  };
  accepts(runtimeSnapshotSchema, [snapshot]);
  refuses(runtimeSnapshotSchema, [{ ...snapshot, mimeType: "image/png" }]);
});
