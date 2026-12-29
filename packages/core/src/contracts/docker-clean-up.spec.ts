import assert from "node:assert/strict";
import { test } from "node:test";
import { updateDockerCleanUpSettingsSchema as schema } from "./docker-clean-up";
import { defaultDockerCleanUpSettings as defaults } from "./docker-values";

const accepts = (value: unknown) => schema.safeParse(value).success;

test("until somebody chooses, a clean-up keeps volumes and every image with a name", () => {
  assert.equal(accepts(defaults), true);
  assert.equal(defaults.volumes.include, false);
  assert.equal(defaults.images.scope, "untagged");
});

test("takes whole days up to a year and refuses what it does not know", () => {
  const withDays = (days: unknown) => ({
    ...defaults,
    containers: { include: true, days },
  });
  assert.deepEqual(
    [0, 365, 366, -1, 1.5, "7"].map((days) => accepts(withDays(days))),
    [true, true, false, false, false, false],
  );
  assert.equal(
    accepts({ ...defaults, volumes: { include: true, named: true } }),
    false,
  );
  assert.equal(accepts({ ...defaults, secrets: { include: true } }), false);
});
