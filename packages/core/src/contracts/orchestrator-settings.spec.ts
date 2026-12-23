import assert from "node:assert/strict";
import { test } from "node:test";
import {
  orchestratorSettingsSchema,
  updateOrchestratorSettingsSchema,
} from "./orchestrator-settings";

const ocr = {
  endpoint: "http://ocr-sidecar:4300",
  timeoutMs: 15_000,
  maxImageDimension: 1_600,
  minConfidence: 0.4,
  language: "en",
};
const firewall = { endpoint: "/run/firewall.sock", timeoutMs: 5_000 };
const settings = {
  androidRendering: { mode: "host", renderDevice: "/dev/dri/renderD128" },
  androidContainerSecurity: { profile: "privileged", cgroupnsMode: "private" },
  defaultContainerImage: "redroid/redroid:14.0.0-latest",
  dockerImageRegistry: "registry.example:5000",
  defaultInactivityTimeoutSeconds: 900,
  removeRuntimeOnStop: false,
  maxApkUploadSizeMb: 256,
  services: { ocr, firewall },
};

const accepts = (update: unknown) =>
  updateOrchestratorSettingsSchema.safeParse(update).success;

test("the answer has every setting", () => {
  assert.deepEqual(orchestratorSettingsSchema.parse(settings), settings);
  for (const name of Object.keys(settings))
    assert.ok(
      !orchestratorSettingsSchema.safeParse({ ...settings, [name]: undefined })
        .success,
      name,
    );
  assert.ok(
    !orchestratorSettingsSchema.safeParse({
      ...settings,
      services: { ocr: { ...ocr, timeoutMs: "15000" }, firewall },
    }).success,
  );
});

test("an update takes any of the settings and adds none", () => {
  assert.deepEqual(updateOrchestratorSettingsSchema.parse({}), {});
  assert.deepEqual(updateOrchestratorSettingsSchema.parse(settings), settings);
  for (const [name, value] of Object.entries(settings))
    assert.deepEqual(
      updateOrchestratorSettingsSchema.parse({ [name]: value }),
      {
        [name]: value,
      },
    );
});

test("an update takes null only for the registry and the endpoints", () => {
  for (const name of Object.keys(settings))
    assert.equal(
      accepts({ [name]: null }),
      name === "dockerImageRegistry",
      name,
    );
  assert.ok(accepts({ services: { ocr: { ...ocr, endpoint: null } } }));
  assert.ok(
    accepts({ services: { firewall: { ...firewall, endpoint: null } } }),
  );
  assert.ok(!accepts({ services: { ocr: null } }));
  assert.ok(!accepts({ services: { ocr: { ...ocr, timeoutMs: null } } }));
});

test("an update takes one service without the other", () => {
  assert.deepEqual(
    updateOrchestratorSettingsSchema.parse({ services: { firewall } }),
    { services: { firewall } },
  );
  assert.ok(
    !accepts({ services: { firewall: { ...firewall, timeoutMs: 0 } } }),
  );
});

test("the OCR endpoint is an HTTP URL and the language has 1 to 16 characters", () => {
  const withOcr = (change: object) =>
    accepts({ services: { ocr: { ...ocr, ...change } } });
  assert.ok(withOcr({ endpoint: "https://ocr.example" }));
  for (const endpoint of ["ftp://ocr.example", "/run/ocr.sock", "ocr", ""])
    assert.ok(!withOcr({ endpoint }), endpoint);
  assert.ok(withOcr({ language: "x".repeat(16) }));
  for (const language of ["", " ", "x".repeat(17)])
    assert.ok(!withOcr({ language }), language);
});

test("an update refuses unknown settings at every depth", () => {
  for (const update of [
    { defaultScrcpyTransport: "websocket" },
    { services: { display: firewall } },
    { services: { ocr: { ...ocr, model: "large" } } },
    { services: { firewall: { ...firewall, more: 1 } } },
  ])
    assert.ok(!accepts(update), JSON.stringify(update));
});

test("an update checks how Android renders", () => {
  for (const androidRendering of [
    [],
    {},
    { mode: "host", renderDevice: null },
    { mode: "host", renderDevice: "/dev/sda" },
  ])
    assert.ok(!accepts({ androidRendering }), JSON.stringify(androidRendering));
});
