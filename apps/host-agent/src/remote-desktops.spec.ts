import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { Dial } from "@rebroid/core/relay/dial";
import { RelayTargets } from "@rebroid/core/relay/targets";
import { interfacesOf } from "@rebroid/core/relay/testing";
import { hasContainerNetwork, remoteDesktopsService } from "./remote-desktops";
import { memoryLog } from "./testing/orchestrator";

const hostId = "6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01";
const names: Record<string, string[]> = {
  "rebroid.example.com": ["192.0.2.10"],
  "pc.lan": ["192.168.1.20"],
  "sneaky.lan": ["192.0.2.10"],
};
const dialled = vi.fn<Dial>();
const { log, lines } = memoryLog();

const lookUp = vi.fn(async (name: string) => names[name] ?? []);

const serviceOn = (isIsolated = () => false) =>
  remoteDesktopsService({
    hostId,
    rebroid: "https://rebroid.example.com:8443",
    log,
    targets: new RelayTargets([], () =>
      interfacesOf({
        eth0: ["192.168.1.2/24"],
        docker0: ["172.17.0.1/16"],
      }),
    ),
    lookUp,
    dial: dialled,
    isIsolated,
  });

/** Calls it as an agent does, and answers the error as it goes over the wire. */
const connect = async (host: string, service = serviceOn()) => {
  const operation = service.operations["remote.connect"];
  if (operation?.kind !== "duplex") throw new Error("It is a stream.");
  const args = operation.input.parse([hostId, host, 22]);
  try {
    return await operation.open(args, new AbortController().signal);
  } catch (error) {
    return service.encodeError(error, "remote.connect");
  }
};

beforeEach(() => {
  dialled.mockReset();
  lines.length = 0;
});

test("connects to a computer on the host's network", async () => {
  const stream = new PassThrough();
  dialled.mockResolvedValue(stream as never);
  expect(await connect("pc.lan")).toBe(stream);
  expect(dialled).toHaveBeenCalledWith(
    "192.168.1.20",
    22,
    expect.anything(),
    false,
  );
});

test.each([
  ["the host itself", "192.168.1.2", "own_address"],
  ["its loopback", "127.0.0.1", "own_address"],
  ["a container", "172.17.0.5", "container_address"],
  ["cloud metadata", "169.254.169.254", "reserved_address"],
  ["Rebroid's server", "192.0.2.10", "own_address"],
  ["Rebroid's server by another name", "sneaky.lan", "own_address"],
  ["an unknown name", "nobody.lan", "name_unknown"],
])("refuses %s", async (_what, host, problem) => {
  expect(await connect(host)).toMatchObject({
    type: "RemoteTargetError",
    code: "target_refused",
    problem,
  });
  expect(dialled).not.toHaveBeenCalled();
  // The log of a host is not for what people open.
  expect(lines.join("\n")).not.toContain(host);
});

test("connects to nothing while it does not know where Rebroid is", async () => {
  const service = serviceOn();
  const stream = new PassThrough();
  dialled.mockResolvedValue(stream as never);
  const failOnce = () =>
    lookUp.mockRejectedValueOnce(new Error("getaddrinfo EAI_AGAIN"));

  failOnce();
  expect(await connect("192.0.2.10", service)).toMatchObject({
    code: "target_unreachable",
  });
  failOnce();
  expect(await connect("pc.lan", service)).toMatchObject({
    code: "target_unreachable",
  });
  expect(dialled).not.toHaveBeenCalled();

  expect(await connect("pc.lan", service)).toBe(stream);
  // From then on a failing lookup changes nothing.
  failOnce();
  expect(await connect("192.0.2.10", service)).toMatchObject({
    code: "target_refused",
    problem: "own_address",
  });
  failOnce();
  expect(await connect("pc.lan", service)).toBe(stream);
});

test("takes only its own host", () => {
  const { input } = serviceOn().operations["remote.connect"] as {
    input: { safeParse(value: unknown): { success: boolean } };
  };
  expect(input.safeParse(["other", "pc.lan", 22]).success).toBe(false);
  expect(input.safeParse([hostId, "pc.lan:22", 22]).success).toBe(false);
  expect(input.safeParse([hostId, "pc.lan", 0]).success).toBe(false);
});

test("connects to nothing from a network of containers", async () => {
  expect(
    await connect(
      "pc.lan",
      serviceOn(() => true),
    ),
  ).toMatchObject({
    code: "not_on_host_network",
  });
  expect(dialled).not.toHaveBeenCalled();
});

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true });
});

test("knows a network of containers by its interfaces", () => {
  const networkOf = (interfaces: Record<string, [number, number]>) => {
    const directory = mkdtempSync(join(tmpdir(), "net-"));
    directories.push(directory);
    for (const [name, [index, peer]] of Object.entries(interfaces)) {
      mkdirSync(join(directory, name));
      writeFileSync(join(directory, name, "ifindex"), `${index}\n`);
      writeFileSync(join(directory, name, "iflink"), `${peer}\n`);
    }
    return directory;
  };
  const isolated = networkOf({ lo: [1, 1], eth0: [7, 8] });
  expect(hasContainerNetwork(isolated, () => true)).toBe(true);
  expect(hasContainerNetwork(isolated, () => false)).toBe(false);
  // In a system container the host's own interface is one end of a pair too.
  const host = networkOf({ lo: [1, 1], eth0: [2, 9], docker0: [3, 3] });
  expect(hasContainerNetwork(host, () => true)).toBe(false);
});
