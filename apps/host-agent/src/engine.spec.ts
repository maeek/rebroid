import { describe, it, beforeEach, beforeAll, afterAll } from "vitest";
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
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

  it("serves an engine that is down, as unreachable", async (t) => {
    const dockerSocketPath = join(await directory(), "docker.sock");
    const dead = createServer((socket) => socket.destroy());
    dead.listen(dockerSocketPath);
    await once(dead, "listening");
    t.onTestFinished(() => void dead.close());
    const engine = await localEngineOf(
      { dockerSocketPath },
      hostId,
      memoryLog().log,
      onTheHost,
    );
    assert.ok(engine);
    const feed = engine.service.operations["engine.feed"];
    assert.ok(feed.kind === "feed");
    const ending = new AbortController();
    const first = await new Promise((resolve) =>
      feed.feed(resolve, ending.signal),
    );
    ending.abort();
    engine.stop();
    assert.deepEqual(first, {
      type: "engine",
      state: "unreachable",
      message: "The container engine is unavailable.",
    });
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

  it("does not change the agent's own container, whatever it is called by", async () => {
    const service = await serve(inContainer(containerId("a")));
    for (const [name, ...args] of [
      ["engine.containers.stop", ref("agent")],
      ["engine.containers.remove", ref("agent"), force],
      ["engine.containers.startEdit", ref("agent"), edit],
      ["engine.containers.copy", ref("agent"), copy],
      ["engine.networks.detach", ref("lab"), "agent"],
      ["engine.networks.connect", ref("spare"), "agent", anywhere],
    ] as const)
      isRefused(await run(service, name, ...args), /its own container/);
    assert.deepEqual(docker.changes, []);
  });

  it("does not change what a Rebroid manages", async () => {
    const service = await serve(onTheHost);
    for (const [name, ...args] of [
      ["engine.containers.start", ref("managed")],
      ["engine.containers.stop", ref("managed")],
      ["engine.containers.remove", ref("managed"), force],
      ["engine.containers.startEdit", ref("managed"), edit],
      ["engine.containers.copy", ref("managed"), copy],
      ["engine.networks.detach", ref("lab"), "managed"],
      ["engine.networks.connect", ref("spare"), "managed", anywhere],
      ["engine.networks.connect", ref("devices"), "db", anywhere],
    ] as const)
      isRefused(await run(service, name, ...args), /manages this resource/);
    assert.deepEqual(docker.changes, []);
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
