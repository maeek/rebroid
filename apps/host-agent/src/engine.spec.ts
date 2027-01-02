import { describe, it, beforeEach, beforeAll, afterAll } from "vitest";
import { strict as assert } from "node:assert";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentService } from "@rebroid/agent-protocol";
import { localEngineOf } from "./engine";
import { containerId, startFakeDocker } from "./testing/fake-docker";
import { memoryLog } from "./testing/orchestrator";

const hostId = "host-1";
const force = { force: true };
const ref = (id: string) => ({ hostId, id });
const edit = {
  changes: { env: { set: { TZ: "UTC" }, remove: [] } },
  acceptNewImage: false,
};
const copy = { ...edit, name: "db-2", start: true };
const anywhere = { ipv4Address: null, ipv6Address: null, aliases: [] };
const managedRefusal =
  "A Rebroid manages this resource, so it cannot be changed through the host's agent.";
const directory = () => mkdtemp(join(tmpdir(), "rebroid-agent-"));

const onTheHost = { inContainer: () => false, mountInfo: () => "" };
const inContainer = (id: string) => ({
  inContainer: () => true,
  mountInfo: () =>
    `36 35 98:0 /var/lib/docker/containers/${id}/hostname /etc/hostname rw - ext4 /dev/sda rw`,
});
const somewhere = { inContainer: () => true, mountInfo: () => "" };

/** Calls an operation as the link does, and answers with what the other end gets. */
const run = async (service: AgentService, name: string, ...args: unknown[]) => {
  const operation = service.operations[name];
  if (operation?.kind !== "read" && operation?.kind !== "change")
    throw new Error(`There is no call ${name}.`);
  try {
    const signal = new AbortController().signal;
    return await operation.run(operation.input.parse(args), signal);
  } catch (error) {
    return service.encodeError(error, name);
  }
};

const isRefused = (answer: unknown, message: RegExp) => {
  const { kind, message: text } = answer as { kind: string; message: string };
  assert.equal(kind, "refused");
  assert.match(text, message);
};

describe("localEngineOf", () => {
  it("has none without a socket, and says so once", async () => {
    const dir = await directory();
    const file = join(dir, "file");
    await writeFile(file, "");
    for (const dockerSocketPath of [join(dir, "nothing"), file, dir]) {
      const { log, lines } = memoryLog();
      const engine = await localEngineOf(
        { dockerSocketPath },
        hostId,
        log,
        onTheHost,
      );
      assert.equal(engine, null);
      assert.equal(lines.length, 1);
      assert.match(lines[0], /Docker is not served/);
    }
  });
});

describe("the served engine", () => {
  let docker: Awaited<ReturnType<typeof startFakeDocker>>;
  let dockerSocketPath: string;
  beforeAll(async () => {
    dockerSocketPath = join(await directory(), "docker.sock");
    docker = await startFakeDocker(dockerSocketPath);
  });
  afterAll(() => docker.close());
  beforeEach(() => {
    docker.changes.length = 0;
  });

  const serve = async (surroundings: typeof onTheHost) => {
    const { log } = memoryLog();
    const config = { dockerSocketPath };
    const engine = await localEngineOf(config, hostId, log, surroundings);
    assert.ok(engine);
    return engine.service;
  };

  it("is reached through its socket, whatever DOCKER_HOST says", async (t) => {
    const previous = process.env.DOCKER_HOST;
    t.onTestFinished(() => {
      if (previous === undefined) delete process.env.DOCKER_HOST;
      else process.env.DOCKER_HOST = previous;
    });
    process.env.DOCKER_HOST = "tcp://127.0.0.1:1";
    const service = await serve(onTheHost);
    const info = await run(service, "engine.system.info", hostId);
    assert.equal((info as { name: string }).name, "docker-host");
  });

  it("changes what is not its own", async () => {
    const service = await serve(inContainer(containerId("a")));
    await run(service, "engine.containers.stop", ref("db"));
    await run(service, "engine.containers.remove", ref("db"), force);
    await run(service, "engine.networks.detach", ref("lab"), "db");
    await run(service, "engine.networks.connect", ref("spare"), "db", anywhere);
    await run(service, "engine.networks.remove", ref("lab"));
    assert.deepEqual(docker.changes, [
      `POST /containers/${containerId("b")}/stop`,
      `DELETE /containers/${containerId("b")}`,
      "POST /networks/lab/disconnect",
      "POST /networks/spare/connect",
      "DELETE /networks/lab",
    ]);
  });

  it("keeps the environment of what a Rebroid manages to itself", async () => {
    const service = await serve(onTheHost);
    const inspected = (id: string) =>
      run(service, "engine.containers.inspect", ref(id)).then(JSON.stringify);
    assert.match(await inspected("db"), /hunter2/);
    const managed = await inspected("managed");
    assert.match(managed, /PASSWORD=\(hidden\)/);
    assert.doesNotMatch(managed, /hunter2/);
    assert.deepEqual(
      await run(service, "engine.containers.settings", ref("managed")),
      {
        editRefusal: managedRefusal,
        copyRefusal: managedRefusal,
        values: null,
      },
    );
  });

  it("measures volumes with its own image, so not outside a container", async () => {
    const measure = async (surroundings: typeof onTheHost) =>
      run(await serve(surroundings), "engine.volumes.measureSizes", hostId, []);
    assert.deepEqual(await measure(inContainer(containerId("a"))), []);
    isRefused(await measure(onTheHost), /does not find the container/);
  });

  it("changes no containers and networks when it cannot find itself", async () => {
    const service = await serve(somewhere);
    for (const [name, ...args] of [
      ["engine.containers.start", ref("db")],
      ["engine.containers.stop", ref("db")],
      ["engine.containers.remove", ref("db"), force],
      ["engine.containers.startEdit", ref("db"), edit],
      ["engine.containers.copy", ref("db"), copy],
      ["engine.networks.detach", ref("lab"), "db"],
      ["engine.networks.connect", ref("spare"), "db", anywhere],
      ["engine.networks.remove", ref("lab")],
    ] as const)
      isRefused(await run(service, name, ...args), /cannot tell/);
    assert.deepEqual(docker.changes, []);

    await run(service, "engine.volumes.remove", ref("data"));
    assert.deepEqual(docker.changes, ["DELETE /volumes/data"]);
  });
});
