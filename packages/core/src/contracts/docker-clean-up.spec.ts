import { test } from "vitest";
import assert from "node:assert/strict";
import { updateDockerCleanUpSettingsSchema as schema } from "./docker-clean-up";
import { defaultDockerCleanUpSettings as defaults } from "./docker-values";

const accepts = (value: unknown) => schema.safeParse(value).success;

test("until somebody chooses, a clean-up keeps volumes and every image with a name", () => {
  assert.equal(accepts(defaults), true);
  assert.equal(defaults.volumes.include, false);
  assert.equal(defaults.images.scope, "untagged");
});
