import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  androidContainerSecuritySettingsSchema,
  androidRenderingSettingsSchema,
  defaultImageReferenceSchema,
  firewallServiceSettingsSchema,
  ocrServiceSettingsSchema,
  runtimeSettingsSchema,
} from "./settings-forms";

const accepts = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).success;

/** Checks single fields of an otherwise valid object. */
const checkFields = (
  schema: z.ZodType,
  valid: Record<string, unknown>,
  fields: Record<string, { accepted: unknown[]; refused: unknown[] }>,
) => {
  assert.ok(accepts(schema, valid));
  for (const [field, { accepted, refused }] of Object.entries(fields)) {
    for (const value of accepted)
      assert.ok(
        accepts(schema, { ...valid, [field]: value }),
        `${field} takes ${JSON.stringify(value)}`,
      );
    for (const value of [...refused, undefined])
      assert.ok(
        !accepts(schema, { ...valid, [field]: value }),
        `${field} refuses ${JSON.stringify(value)}`,
      );
  }
};

test("the default image is one reference of 3 to 512 characters", () => {
  for (const image of [
    "abc",
    "redroid/redroid:14.0.0-latest",
    "registry.example:5000/redroid@sha256:abc",
    "[::1]:5000/redroid",
    "x".repeat(512),
  ])
    assert.ok(accepts(defaultImageReferenceSchema, image), image);
  for (const image of [
    "ab",
    "  ab  ",
    "x".repeat(513),
    "red roid",
    "https://registry.example/redroid",
  ])
    assert.ok(!accepts(defaultImageReferenceSchema, image), image);
  assert.equal(defaultImageReferenceSchema.parse(" redroid "), "redroid");
});

test("the runtime settings keep their limits", () => {
  checkFields(
    runtimeSettingsSchema,
    {
      defaultInactivityTimeoutSeconds: 900,
      maxApkUploadSizeMb: 256,
      removeRuntimeOnStop: false,
    },
    {
      defaultInactivityTimeoutSeconds: {
        accepted: [-1, 86_400],
        refused: [-2, 86_401, 1.5, "900", null],
      },
      maxApkUploadSizeMb: { accepted: [1, 512], refused: [0, 513, 1.5] },
      removeRuntimeOnStop: { accepted: [true], refused: ["true", null] },
    },
  );
});

test("host rendering needs a render device, and software rendering takes none", () => {
  const rendering = (mode: unknown, renderDevice: unknown) =>
    androidRenderingSettingsSchema.safeParse({ mode, renderDevice });
  assert.ok(rendering("software", null).success);
  assert.ok(rendering("host", "/dev/dri/renderD128").success);
  assert.ok(!rendering("gpu", null).success);
  assert.ok(
    !accepts(androidRenderingSettingsSchema, {
      mode: "software",
      renderDevice: null,
      more: 1,
    }),
  );
  for (const [mode, device] of [
    ["host", null],
    ["host", "/dev/sda"],
    ["host", `/dev/dri/renderD${"1".repeat(64)}`],
    ["software", "/dev/sda"],
  ])
    assert.deepEqual(
      rendering(mode, device).error?.issues.map(({ path, message }) => ({
        path,
        message,
      })),
      [
        {
          path: ["renderDevice"],
          message: "Enter a DRM render device such as /dev/dri/renderD128.",
        },
      ],
      `${mode} ${device}`,
    );
});

test("the container security settings take only the known modes", () => {
  checkFields(
    androidContainerSecuritySettingsSchema,
    { profile: "privileged", cgroupnsMode: "private" },
    {
      profile: { accepted: ["restricted", "hardened"], refused: ["open"] },
      cgroupnsMode: { accepted: ["host"], refused: ["shared"] },
    },
  );
  assert.ok(
    !accepts(androidContainerSecuritySettingsSchema, {
      profile: "privileged",
      cgroupnsMode: "private",
      more: 1,
    }),
  );
});

const ocr = {
  endpoint: "http://ocr-sidecar:4300",
  timeoutMs: 15_000,
  maxImageDimension: 1_600,
  minConfidence: 0.4,
  language: "en",
};

test("the OCR settings keep their limits", () => {
  checkFields(ocrServiceSettingsSchema, ocr, {
    endpoint: {
      accepted: [null, "https://ocr.example"],
      refused: ["", "ftp://ocr.example", "/run/ocr.sock"],
    },
    timeoutMs: { accepted: [100, 120_000], refused: [99, 120_001, 100.5] },
    maxImageDimension: { accepted: [320, 4_096], refused: [319, 4_097, 320.5] },
    minConfidence: { accepted: [0, 0.55, 1], refused: [-0.1, 1.1, "1"] },
    language: {
      accepted: ["e", "x".repeat(16)],
      refused: [" ", "x".repeat(17)],
    },
  });
  assert.deepEqual(
    ocrServiceSettingsSchema.parse({
      ...ocr,
      endpoint: ` ${ocr.endpoint} `,
      language: " en ",
    }),
    ocr,
  );
});

test("a wrong OCR endpoint says what it must be", () => {
  assert.deepEqual(
    ocrServiceSettingsSchema
      .safeParse({ ...ocr, endpoint: "ocr" })
      .error?.issues.map(({ path, message }) => ({ path, message })),
    [{ path: ["endpoint"], message: "Enter an HTTP or HTTPS URL." }],
  );
});

test("the firewall settings keep their limits", () => {
  checkFields(
    firewallServiceSettingsSchema,
    { endpoint: "/run/firewall.sock", timeoutMs: 5_000 },
    {
      endpoint: {
        accepted: [null, "http://firewall:4400"],
        refused: ["", " "],
      },
      timeoutMs: { accepted: [100, 120_000], refused: [99, 120_001, 100.5] },
    },
  );
});
