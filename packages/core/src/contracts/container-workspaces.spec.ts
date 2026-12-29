import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearWorkspaceOwnersSchema,
  type ContainerWorkspace,
  containerWorkspaceEventSchema,
  containerWorkspaceSchema,
  containerWorkspacesSchema,
  type CreateContainerWorkspace,
  createContainerWorkspaceSchema,
  deleteContainerWorkspaceSchema,
  type SaveWorkspaceTemplate,
  saveWorkspaceTemplateSchema,
  setWorkspaceColorSchema,
  workspaceCatalogSchema,
} from "./container-workspaces";

const workspace: ContainerWorkspace = {
  id: "7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01",
  name: "Research browser",
  ownerUserId: "alice",
  state: "running",
  template: { id: "4be2a0f1-6a54-4d0e-9f0c-1f4f3f6b7a01", name: "Browser" },
  keepsHome: true,
  cleanRun: false,
  idleLimit: { minutes: 60, inheritedMinutes: 60, own: false },
  image: {
    id: "browser",
    name: "Chromium",
    digest: "sha256:0f5e",
    selkiesVersion: "2.3.1",
    updateAvailable: false,
  },
  files: { uploads: true, downloads: true },
  memoryMb: 2048,
  cpus: 1.5,
  pull: null,
  problem: null,
  lastViewedAt: "2026-12-24T10:00:00.000Z",
  stopsAt: null,
  usedByWorkflow: false,
  createdAt: "2026-12-24T09:00:00.000Z",
  updatedAt: "2026-12-24T10:00:00.000Z",
};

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

test("a color is one of the fixed ones, or null for automatic", () => {
  const sets = (color: unknown) =>
    setWorkspaceColorSchema.safeParse({ color }).success;
  for (const color of ["blue", null]) {
    assert.equal(saves({ color }), true);
    assert.equal(sets(color), true);
  }
  for (const color of ["navy", "#0000ff", ""]) {
    assert.equal(saves({ color }), false);
    assert.equal(sets(color), false);
  }
  assert.equal(setWorkspaceColorSchema.safeParse({}).success, false);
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

test("a deletion says what happens to the home folder", () => {
  const accepts = (body: unknown) =>
    deleteContainerWorkspaceSchema.safeParse(body).success;
  assert.equal(accepts({ deleteHome: true }), true);
  assert.equal(accepts({ deleteHome: false }), true);
  assert.equal(accepts({}), false);
  assert.equal(accepts({ deleteHome: "false" }), false);
});

test("owners are cleared for the accounts a request names", () => {
  const accepts = (body: unknown) =>
    clearWorkspaceOwnersSchema.safeParse(body).success;
  assert.equal(accepts({ ownerUserIds: ["alice", "bob"] }), true);
  assert.equal(accepts({ ownerUserIds: [] }), false);
  assert.equal(accepts({ ownerUserIds: [""] }), false);
  assert.equal(accepts({}), false);
});

test("an answer drops what it does not name", () => {
  assert.deepEqual(
    containerWorkspaceSchema.parse({
      ...workspace,
      env: ["SELKIES_MASTER_TOKEN=secret"],
      reservation: "token",
    }),
    workspace,
  );
});

test("a state of a newer orchestrator does not fail the list", () => {
  const answer = { workspaces: [{ ...workspace, state: "hibernating" }] };
  assert.deepEqual(containerWorkspacesSchema.parse(answer), answer);
});

test("the list says why the engine was not read", () => {
  const answer = {
    workspaces: [{ ...workspace, state: "unknown" }],
    unavailable: "container_engine_unavailable",
  };
  assert.deepEqual(containerWorkspacesSchema.parse(answer), answer);
});

test("the catalog names each image by digest, with its size", () => {
  const catalog = {
    images: [
      {
        id: "browser",
        name: "Chromium",
        category: "browsers",
        digest: "sha256:0f5e",
        description: "",
        registry: null,
        pinnedOn: "2026-12-22",
        takesArguments: true,
        downloadMb: 725,
        defaults: { memoryMb: 2048, cpus: 2 },
      },
    ],
    limits: { maxOpen: 3, maxCpus: 4, maxMemoryMb: 8192 },
    idleMinutes: null,
    firewallMissing: true,
    relayInstalled: false,
  };
  assert.deepEqual(workspaceCatalogSchema.parse(catalog), catalog);
});

test("events are told apart by their kind", () => {
  for (const event of [
    { kind: "container-workspaces", workspaces: [workspace] },
    { kind: "container-workspace", workspace },
    { kind: "container-workspace-removed", id: workspace.id },
  ])
    assert.deepEqual(containerWorkspaceEventSchema.parse(event), event);
  assert.equal(
    containerWorkspaceEventSchema.safeParse({ kind: "machine" }).success,
    false,
  );
});
