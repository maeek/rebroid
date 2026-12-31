import { test } from "vitest";
import assert from "node:assert/strict";
import {
  type CreateContainerWorkspace,
  createContainerWorkspaceSchema,
  type SaveWorkspaceTemplate,
  saveWorkspaceTemplateSchema,
} from "./container-workspaces";

const accepts = (body: unknown) =>
  createContainerWorkspaceSchema.safeParse(body).success;

const templateId = "4be2a0f1-6a54-4d0e-9f0c-1f4f3f6b7a01";

test("a workspace is made from a template and nothing else", () => {
  const body: CreateContainerWorkspace = { templateId };
  assert.deepEqual(createContainerWorkspaceSchema.parse(body), body);
  assert.equal(accepts({ templateId, keepHome: false }), true);
  for (const wrong of [
    {},
    { templateId: "firefox" },
    { templateId, imageId: "firefox" },
    { templateId, memoryMb: 65_536 },
    { templateId, cpus: 64 },
    { templateId, ownerUserId: "bob" },
    { templateId, env: ["PASSWORD=x"] },
  ])
    assert.equal(accepts(wrong), false, JSON.stringify(wrong));
});

const template: SaveWorkspaceTemplate = {
  name: "Browser",
  description: "",
  enabled: true,
  image: { source: "catalogue", id: "firefox" },
  home: "kept",
  containersPerUser: 1,
  audience: "everyone",
  groupIds: [],
  settings: {
    memoryMb: 2048,
    cpus: 1,
    idleMinutes: null,
    clipboard: true,
    uploads: true,
    downloads: true,
    network: {
      internet: true,
      localNetworks: [],
      allLocalNetworks: false,
      egressGatewayId: null,
    },
    appArguments: "",
    environment: [],
    command: [],
  },
};
const saves = (patch: object) =>
  saveWorkspaceTemplateSchema.safeParse({ ...template, ...patch }).success;
const savesSettings = (patch: object) =>
  saves({ settings: { ...template.settings, ...patch } });

test("a template takes an image of the catalogue or an own one", () => {
  assert.deepEqual(saveWorkspaceTemplateSchema.parse(template), template);
  for (const reference of [
    "firefox",
    "linuxserver/firefox:latest",
    "ghcr.io/example/desktop:1.0",
    `localhost:5000/desktop@sha256:${"a".repeat(64)}`,
  ])
    assert.equal(saves({ image: { source: "own", reference } }), true);
  for (const reference of [
    "",
    "a/../b",
    "a//b",
    "a b",
    "a?x=1",
    "A/b",
    "a:b:c",
  ])
    assert.equal(saves({ image: { source: "own", reference } }), false);
  assert.equal(saves({ image: { source: "own", id: "firefox" } }), false);
});

test("a template sets no variable that Rebroid depends on, and none twice", () => {
  const sets = (...names: string[]) =>
    savesSettings({
      environment: names.map((name) => ({ name, value: "x" })),
    });
  assert.equal(sets("TITLE", "TZ", "CHROME_CLI"), true);
  for (const name of [
    "SELKIES_MASTER_TOKEN",
    "selkies_mode",
    "FILE__SELKIES_MASTER_TOKEN",
    "CUSTOM_PORT",
    "PASSWORD",
    "DOCKER_MODS",
    "LD_PRELOAD",
    "A=B",
    "1A",
    "",
  ])
    assert.equal(sets(name), false, name);
  assert.equal(sets("TITLE", "TITLE"), false);
  assert.equal(
    savesSettings({ environment: [{ name: "A", value: "x\nB=y" }] }),
    false,
  );
});

test("a template opens local addresses only", () => {
  const opens = (...localNetworks: string[]) =>
    savesSettings({ network: { ...template.settings.network, localNetworks } });
  assert.equal(opens("192.168.1.0/24", "10.0.0.5"), true);
  for (const network of [
    "0.0.0.0/0",
    "8.8.8.8",
    "169.254.169.254",
    "127.0.0.1",
    "192.0.0.0/8",
    "fd00::/8",
  ])
    assert.equal(opens(network), false, network);
});
