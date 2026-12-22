import { strict as assert } from "node:assert";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { startOrchestrator } from "./testing/orchestrator";

const until = async (what: string, holds: () => boolean) => {
  const deadline = performance.now() + 10_000;
  while (!holds()) {
    if (performance.now() > deadline) throw new Error(`Never: ${what}`);
    await delay(10);
  }
};

/** The agent as the container runs it, without a libvirt daemon. */
const startAgent = (stateDir: string, token?: string) => {
  const child: ChildProcess = spawn(
    process.execPath,
    [resolve(__dirname, "index.js")],
    {
      env: {
        REBROID_AGENT_STATE_DIR: stateDir,
        LIBVIRT_SOCKET_DIR: join(stateDir, "no-libvirt"),
        ...(token ? { REBROID_AGENT_TOKEN: token } : {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on("data", (chunk) => (output += String(chunk)));
  }
  const exited = once(child, "exit").then(([code]) => code as number | null);
  return { child, exited, output: () => output };
};

describe("the agent process", () => {
  it("exits with code 78 without an identity and a token", async () => {
    const agent = startAgent(await mkdtemp(join(tmpdir(), "rebroid-agent-")));
    assert.equal(await agent.exited, 78);
    assert.match(agent.output(), /not enrolled/);
  });

  it("loads nothing of SSH, which only the orchestrator has", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "rebroid-agent-"));
    const { status, stdout } = spawnSync(
      process.execPath,
      [
        "-e",
        `process.on("exit", () => console.log(JSON.stringify(Object.keys(require.cache))));
        require("@rebroid/libvirt-adapter/contracts");
        require("./index.js");`,
      ],
      {
        cwd: __dirname,
        env: { REBROID_AGENT_STATE_DIR: stateDir },
        encoding: "utf8",
      },
    );
    assert.equal(status, 78);
    const loaded = JSON.parse(
      stdout.trim().split("\n").at(-1) ?? "",
    ) as string[];
    assert.ok(
      loaded.some((path) => path.endsWith("libvirt-adapter/dist/index.js")),
    );
    assert.deepEqual(
      loaded.filter((path) => /\/(?:ssh|ssh2)(?:\/|\.js$)/.test(path)),
      [],
    );
  });

  it("enrols, connects, and does so again with the spent token", async (t) => {
    const orchestrator = await startOrchestrator("host-1");
    t.after(() => orchestrator.close());
    const stateDir = await mkdtemp(join(tmpdir(), "rebroid-agent-"));
    const token = orchestrator.token();
    for (const run of [1, 2]) {
      const agent = startAgent(stateDir, token);
      t.after(() => agent.child.kill("SIGKILL"));
      await until(
        `connected in run ${run}`,
        () => orchestrator.heard.at(-1)?.status === "connected",
      );
      agent.child.kill("SIGTERM");
      assert.equal(await agent.exited, 0);
      await until(
        "the host is away",
        () => orchestrator.heard.at(-1)?.status === "disconnected",
      );
      assert.ok(!agent.output().includes(token));
      assert.ok(!agent.output().includes("PRIVATE KEY"));
    }
  });
});
