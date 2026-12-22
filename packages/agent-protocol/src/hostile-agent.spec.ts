import { strict as assert } from "node:assert";
import { resolve } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { after, before, describe, it, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import { z } from "zod";
import type { HostSession } from "./agent-session";
import { listOf } from "./messages";
import type { Attack, HostileAgentInput } from "./testing/hostile-agent";
import {
  type LinkWorld,
  read,
  startLinkWorld,
  answerHello,
} from "./testing/link-world";
import { AgentLinkError, type AgentSession } from "./types";

const MAX_BLOCK_MS = 500;
const MAX_MEMORY_MB = 400;

/** As many required fields as the largest results have: each one missing is an issue zod collects. */
const recordSchema = z.object(
  Object.fromEntries(
    Array.from({ length: 40 }, (_, index) => [
      `field${index}`,
      index % 2 ? z.string() : z.number(),
    ]),
  ),
);
const listSchema = listOf(recordSchema);

const usedMb = () => {
  const { heapUsed, external } = process.memoryUsage();
  return (heapUsed + external) / 1024 / 1024;
};

describe("a hostile agent", () => {
  let world: LinkWorld;
  let honest: AgentSession;
  before(async () => {
    world = await startLinkWorld();
    honest = (await world.connectedHost({ "test.ping": read(() => "pong") }))
      .session;
  });
  after(() => world.close());

  /**
   * Runs `provoke` against an agent that attacks, while another host's calls
   * go on. Fails when the event loop, the memory or those calls suffer.
   */
  const survive = async (
    t: TestContext,
    attack: Attack,
    provoke: (session: AgentSession) => Promise<unknown>,
  ) => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const workerData: HostileAgentInput = {
      identity,
      port: world.port,
      attack,
    };
    const worker = new Worker(resolve(__dirname, "testing/hostile-agent.js"), {
      workerData,
    });
    try {
      const session = await watch.connected();
      const memoryBefore = usedMb();
      let peakMb = 0;
      let slowestMs = 0;
      let isOver = false;
      const loop = monitorEventLoopDelay({ resolution: 5 });
      loop.enable();
      const others = (async () => {
        while (!isOver) {
          const startedAt = performance.now();
          await honest.call("test.ping", [], { deadlineMs: 5_000 });
          slowestMs = Math.max(slowestMs, performance.now() - startedAt);
          peakMb = Math.max(peakMb, usedMb() - memoryBefore);
          await delay(20);
        }
      })();
      await provoke(session).finally(() => {
        isOver = true;
      });
      await others;
      loop.disable();
      const blockedMs = loop.max / 1e6;
      t.diagnostic(
        `blocked ${blockedMs.toFixed(0)} ms, ${peakMb.toFixed(0)} MB, others waited ${slowestMs.toFixed(0)} ms`,
      );
      assert.ok(blockedMs < MAX_BLOCK_MS, `blocked for ${blockedMs} ms`);
      assert.ok(peakMb < MAX_MEMORY_MB, `${peakMb} MB`);
      assert.ok(slowestMs < 2 * MAX_BLOCK_MS, `others: ${slowestMs} ms`);
      return { hostId, identity, watch };
    } finally {
      await worker.terminate();
    }
  };

  const validated = async (session: AgentSession) => {
    const { result } = await session.call("test.list", [], {
      deadlineMs: 20_000,
    });
    return listSchema.safeParse(result).success;
  };

  it("cannot block the process with replies full of small values", async (t) => {
    await survive(t, "many-values", async (session) => {
      const results = await Promise.all(
        Array.from({ length: 64 }, () => validated(session)),
      );
      assert.ok(results.every((isValid) => !isValid));
    });
  });

  const isCutOff = async ({
    hostId,
    identity,
    watch,
  }: Awaited<ReturnType<typeof survive>>) => {
    assert.equal(watch.last, "disconnected");
    const early = await world.rawAgent(identity);
    assert.equal(await early.refusal, "misbehaved");
    const now = world.now();
    world.setNow(now + 59_000);
    const stillEarly = await world.rawAgent(identity);
    assert.equal(await stillEarly.refusal, "misbehaved");
    world.setNow(now + 61_000);
    const later = await world.rawAgent(identity);
    answerHello(later);
    await watch.connected();
    assert.ok(world.linkLog.has(hostId));
  };

  it("is cut off for replies that never end", async (t) => {
    const attacked = await survive(t, "endless-replies", async (session) => {
      const calls = await Promise.allSettled(
        Array.from({ length: 64 }, () =>
          session.call("test.any", [], { deadlineMs: 20_000 }),
        ),
      );
      assert.ok(
        calls.every(
          (call) =>
            call.status === "rejected" &&
            call.reason instanceof AgentLinkError &&
            ["lost", "unusable"].includes(call.reason.kind),
        ),
      );
    });
    await isCutOff(attacked);
  });

  it("cannot fill the memory with single bytes", async (t) => {
    await survive(t, "single-bytes", async (session) => {
      await assert.rejects(
        session.call("test.any", [], { deadlineMs: 3_000 }),
        (error) => error instanceof AgentLinkError,
      );
    });
  });

  it("cannot fill the memory through a console nobody reads", async (t) => {
    for (const attack of ["single-bytes", "padded-bytes"] as const) {
      await survive(t, attack, async (session) => {
        const opened = await (session as HostSession).calls.openDuplex(
          "test.console",
          [],
          { deadlineMs: 5_000 },
        );
        // An agent that ignores the window is cut off by HTTP/2 itself.
        opened.on("error", () => undefined);
        await delay(3_000);
        opened.destroy();
      });
    }
  });

  const watched = (session: AgentSession) =>
    new Promise<number>((resolvePromise) => {
      let frames = 0;
      session.watch("test.feed", {
        frame: (frame) => {
          frames += 1;
          recordSchema.safeParse(frame);
        },
        closed: () => resolvePromise(frames),
      });
    });

  it("is cut off for endless snapshots", async (t) => {
    await isCutOff(
      await survive(t, "endless-snapshots", async (session) => {
        assert.ok((await watched(session)) > 0);
      }),
    );
  });

  it("is cut off for a flood of changes", async (t) => {
    await isCutOff(
      await survive(t, "change-flood", async (session) => {
        assert.ok((await watched(session)) > 10_000);
      }),
    );
  });

  for (const attack of [
    "goaway-flood",
    "window-update-flood",
    "altsvc-flood",
  ] as const) {
    it(`is cut off for a ${attack}`, async (t) => {
      await isCutOff(
        await survive(t, attack, async (session) => {
          await assert.rejects(
            session.call("test.any", [], { deadlineMs: 20_000 }),
            (error) => error instanceof AgentLinkError && error.kind === "lost",
          );
        }),
      );
    });
  }
});
