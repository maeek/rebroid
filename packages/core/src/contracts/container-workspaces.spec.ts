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
  workspaceCatalogSchema,
} from "./container-workspaces";

const workspace: ContainerWorkspace = {
  id: "7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01",
  name: "Research browser",
  ownerUserId: "alice",
  state: "running",
  image: {
    id: "browser",
    name: "Chromium",
    digest: "sha256:0f5e",
    selkiesVersion: "2.3.1",
    updateAvailable: false,
  },
  memoryMb: 2048,
  cpus: 1.5,
  pull: null,
  problem: null,
  lastViewedAt: "2026-12-24T10:00:00.000Z",
  stopsAt: null,
  createdAt: "2026-12-24T09:00:00.000Z",
  updatedAt: "2026-12-24T10:00:00.000Z",
};

const accepts = (body: unknown) =>
  createContainerWorkspaceSchema.safeParse(body).success;

test("a workspace needs a name and an image, and takes a size", () => {
  const body: CreateContainerWorkspace = {
    name: "Research browser",
    imageId: "browser",
  };
  assert.deepEqual(createContainerWorkspaceSchema.parse(body), body);
  const sized = { ...body, memoryMb: 4096, cpus: 1.5, start: false };
  assert.deepEqual(createContainerWorkspaceSchema.parse(sized), sized);
});

test("a request with a size out of range or an unknown field is refused", () => {
  const body = { name: "Research browser", imageId: "browser" };
  for (const wrong of [
    { name: "Research browser" },
    { imageId: "browser" },
    { ...body, imageId: "" },
    { ...body, memoryMb: 511 },
    { ...body, memoryMb: 1024.5 },
    { ...body, cpus: 0.25 },
    { ...body, cpus: Number.POSITIVE_INFINITY },
    { ...body, cpus: "2" },
    { ...body, image: "linuxserver/chromium:latest" },
    { ...body, ownerUserId: "bob" },
    { ...body, env: ["PASSWORD=x"] },
  ])
    assert.equal(accepts(wrong), false, JSON.stringify(wrong));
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
        pinnedOn: "2026-12-22",
        selkiesVersion: "2.3.1",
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
