import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { AgentService } from "@rebroid/agent-protocol";
import type { Dial } from "@rebroid/core/relay/dial";
import { LocalEngine } from "@rebroid/engine-adapter";
import { startFakeWorkspaceHost } from "../testing/fake-workspace-engine";
import { memoryLog } from "../testing/orchestrator";
import { HostFirewall } from "./host-firewall";
import { HostWorkspaces } from "./host-workspaces";
import { workspacesService } from "./workspaces-service";

const hostId = "6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01";
const id = "018f2d3c-4b5a-7c6d-8e9f-0a1b2c3d4e5f";
const subnet = "10.213.0.16/28";
const container = {
  id,
  image: "app@sha256:1",
  command: [],
  env: ["SELKIES_MASTER_TOKEN=secret"],
  subnet,
  keepsHome: true,
  memoryMb: 2_048,
  cpus: 1,
  locksMemory: false,
  publicDns: false,
  policy: { allowInternet: true, allowCidrs: ["192.168.1.0/24"] },
};

let directory: string;
let host: Awaited<ReturnType<typeof startFakeWorkspaceHost>>;
let engine: LocalEngine;
let workspaces: HostWorkspaces;
let service: AgentService;
let isIsolated = false;
const dialled = vi.fn<Dial>();
const { log } = memoryLog();

const workspacesIn = (firewallDir: string) =>
  new HostWorkspaces({
    engine,
    firewall: new HostFirewall(firewallDir),
    log,
    isIsolated: () => isIsolated,
    dial: dialled,
  });

/** Calls an operation as the link does, and answers with what the other end gets. */
const call = async (name: string, ...args: unknown[]) => {
  const operation = service.operations[`workspaces.${name}`];
  const { signal } = new AbortController();
  try {
    if (operation?.kind === "duplex")
      return await operation.open(
        operation.input.parse([hostId, ...args]),
        signal,
      );
    if (operation?.kind !== "read" && operation?.kind !== "change")
      throw new Error(`There is no operation ${name}.`);
    return await operation.run(
      operation.input.parse([hostId, ...args]),
      signal,
    );
  } catch (error) {
    return service.encodeError(error, name);
  }
};

const created = async (changes: Partial<typeof container> = {}) => {
  expect(await call("createNetwork", id, subnet)).toBe(true);
  return call("create", { ...container, ...changes });
};

beforeEach(async () => {
  isIsolated = false;
  dialled.mockReset();
  directory = await mkdtemp(join(tmpdir(), "rebroid-workspaces-"));
  host = await startFakeWorkspaceHost(directory);
  engine = new LocalEngine({
    socketPath: host.engineSocket,
    requestTimeoutMs: 5_000,
    limits: {
      slowRequestWarningMs: 5_000,
      maxConcurrentReads: 8,
      longOperationTimeoutMs: 5_000,
      maxConcurrentLongOperations: 4,
    },
    resourcePrefix: "rebroid-agent-6b3f0d2a",
    hostname: "host",
  });
  workspaces = workspacesIn(directory);
  service = workspacesService(hostId, workspaces);
});

afterEach(async () => {
  workspaces.stop();
  engine.stop();
  host.close();
  await rm(directory, { recursive: true, force: true });
});

test("gives a container its limits by itself, and its rules before it starts", async () => {
  const containerId = await created();
  expect(await call("start", id)).toBeNull();

  expect(host.events).toEqual([
    `network ${subnet}`,
    `volume rebroid-agent-6b3f0d2a-workspace-home-${id}`,
    "create",
    "rules",
    "start",
  ]);
  const { request, Name } = host.state.containers.get(containerId as string)!;
  expect(Name).toBe(`rebroid-agent-6b3f0d2a-workspace-${id}`);
  expect(request.HostConfig).toMatchObject({
    CapDrop: ["ALL"],
    SecurityOpt: ["no-new-privileges"],
    Memory: 2_048 * 1024 ** 2,
    MemorySwap: 2_048 * 1024 ** 2,
    PidsLimit: 2_048,
    PublishAllPorts: false,
  });
  expect(host.state.policies.get(id)).toEqual({
    containerId,
    containerIp: "10.213.0.18",
    enabled: true,
    allowCidrs: ["192.168.1.0/24"],
    allowInternet: true,
    blockHost: true,
    generation: expect.any(Number),
  });
  expect(await call("list")).toEqual([
    { ownerId: id, containerId, name: Name, running: true },
  ]);
  expect(await call("inspect", id)).toMatchObject({
    containerId,
    running: true,
    env: container.env,
  });
});

test("starts nothing whose rules are not in place", async () => {
  await created();
  host.state.firewallWorks = false;
  expect(await call("status")).toMatchObject({
    problem: "firewall_unavailable",
  });
  expect(await call("start", id)).toMatchObject({
    code: "firewall_unavailable",
  });
  expect(host.events).not.toContain("start");

  service = workspacesService(hostId, workspacesIn(join(directory, "none")));
  expect(await call("status")).toMatchObject({ problem: "no_firewall" });
  expect(await call("start", id)).toMatchObject({ code: "no_firewall" });
  isIsolated = true;
  expect(await call("start", id)).toMatchObject({
    code: "not_on_host_network",
  });
  expect(host.events).not.toContain("start");
});

test("stops a container that got another address than its rules are for", async () => {
  await created();
  host.state.otherAddress = "10.213.0.19";
  expect(await call("start", id)).toMatchObject({ code: "failed" });
  expect(host.events.slice(-2)).toEqual(["start", "stop"]);
});

test("tells the firewall of every container again, also of those that do not run", async () => {
  await created();
  const later = workspacesIn(directory);
  await later.start();
  later.stop();
  expect([...host.state.policies.keys()]).toEqual([id]);
});

test("removes a container, its network and then its rules, and keeps its files", async () => {
  await created();
  await call("start", id);
  host.events.length = 0;
  expect(await call("clear", id)).toBeNull();
  expect(host.events).toEqual([
    "stop",
    "remove",
    "remove network",
    "remove rules",
  ]);
  expect(host.state.volumes.size).toBe(1);
  await call("removeHome", id, "temporary");
  expect(host.state.volumes.size).toBe(1);
  await call("removeHome", id, "kept");
  expect(host.state.volumes.size).toBe(0);
});

test("connects to the screen of a workspace that runs, and to nothing else", async () => {
  await created();
  expect(await call("connect", id)).toMatchObject({ code: "not_found" });
  await call("start", id);
  const stream = new PassThrough();
  dialled.mockResolvedValue(stream as never);
  expect(await call("connect", id)).toBe(stream);
  expect(dialled).toHaveBeenCalledWith("10.213.0.18", 3_000, expect.anything());
});

test("says that other networks use the addresses", async () => {
  host.state.takenSubnets.add(subnet);
  expect(await call("createNetwork", id, subnet)).toBe(false);
});

test("downloads only an image that the host lacks, and looks into one", async () => {
  expect(await call("startPull", container.image)).toBeNull();
  expect(await call("describeImage", container.image)).toEqual({
    digest: null,
    selkiesVersion: "2.3.1",
  });
  expect(await call("describeImage", "other:1")).toMatchObject({
    code: "not_found",
  });
});

test.each([
  ["a network of the internet", { subnet: "8.8.8.0/28" }],
  [
    "the whole local network as one rule",
    { policy: { allowInternet: true, allowCidrs: ["0.0.0.0/0"] } },
  ],
  [
    "cloud metadata",
    { policy: { allowInternet: true, allowCidrs: ["169.254.169.254/32"] } },
  ],
  ["rights that Rebroid asks for", { capAdd: ["SYS_ADMIN"] }],
  ["a mount", { volumes: [{ name: "/", target: "/host" }] }],
  ["another workspace's name", { id: "../etc" }],
])("refuses %s", (_what, changes) => {
  const operation = service.operations["workspaces.create"];
  expect(
    operation?.kind === "change" &&
      operation.input.safeParse([hostId, { ...container, ...changes }]).success,
  ).toBe(false);
});

test("keeps the secret of the firewall to itself and the service", async () => {
  await call("status");
  const path = join(directory, "secret");
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  const secret = await readFile(path, "utf8");
  expect(secret).toMatch(/^[a-f0-9]{64}$/);
  service = workspacesService(hostId, workspacesIn(directory));
  await call("status");
  expect(await readFile(path, "utf8")).toBe(secret);
});
