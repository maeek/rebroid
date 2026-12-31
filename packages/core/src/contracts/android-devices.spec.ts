import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import {
  listAndroidDeviceNavigationSchema,
  removeAndroidDeviceQuerySchema,
} from "./android-devices";

const id = "6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11";

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.deepEqual(schema.parse(value), value, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

test("a removal keeps the data for any value but true", () => {
  for (const [query, removeData] of [
    [{}, true],
    [{ removeData: "true" }, true],
    [{ removeData: true }, true],
    [{ removeData: "false" }, false],
    [{ removeData: false }, false],
    [{ removeData: "" }, false],
    [{ removeData: "TRUE" }, false],
    [{ removeData: ["true", "true"] }, false],
  ] as const)
    assert.deepEqual(
      removeAndroidDeviceQuerySchema.parse(query),
      { removeData },
      JSON.stringify(query),
    );
  refuses(removeAndroidDeviceQuerySchema, [{ remove: "true" }]);
});

test("the navigation request limits its lists", () => {
  const ids = (count: number) => Array<string>(count).fill(id);
  const query = { applicationIds: [], includeRunning: true };
  accepts(listAndroidDeviceNavigationSchema, [
    query,
    {
      applicationIds: ids(5),
      includeRunning: false,
      excludeIds: ids(512),
      runningLimit: 5,
      locale: "pt-BR",
      ownerUserId: "user-1",
    },
  ]);
  refuses(listAndroidDeviceNavigationSchema, [
    {},
    { applicationIds: [] },
    { ...query, applicationIds: ids(6) },
    { ...query, applicationIds: ["device-1"] },
    { ...query, includeRunning: "true" },
    { ...query, excludeIds: ids(513) },
    { ...query, runningLimit: 0 },
    { ...query, runningLimit: 6 },
    { ...query, locale: "en_US" },
    { ...query, locale: null },
  ]);
});
