import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import { androidRenderingSettingsSchema } from "./settings-forms";

const accepts = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).success;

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
