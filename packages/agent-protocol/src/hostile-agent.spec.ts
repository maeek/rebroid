import { describe, it, beforeAll, afterAll } from "vitest";
import { strict as assert } from "node:assert";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import { z } from "zod";
import { builtFrom } from "../../../test/built";
import { listOf } from "./messages";
import type { Attack, HostileAgentInput } from "./testing/hostile-agent";
import {
  type LinkWorld,
  read,
  startLinkWorld,
  answerHello,
} from "./testing/link-world";
import { AgentLinkError, type AgentSession } from "./types";

// Other test files run beside this one, and take their share of the processor.
const MAX_BLOCK_MS = 4_000;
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
  beforeAll(async () => {
    world = await startLinkWorld();
    honest = (await world.connectedHost({ "test.ping": read(() => "pong") }))
      .session;
  });
  afterAll(() => world.close());

  /**
   * Runs `provoke` against an agent that attacks, while another host's calls
   * go on. Fails when the event loop, the memory or those calls suffer.
   */
  const survive = async (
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
    const worker = new Worker(
      await builtFrom("packages/agent-protocol/src/testing/hostile-agent.ts"),
      {
        workerData,
      },
    );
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

  it("cannot block the process with replies full of small values", async () => {
    await survive("many-values", async (session) => {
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

  it("is cut off for replies that never end", async () => {
    const attacked = await survive("endless-replies", async (session) => {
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

  it("cannot fill the memory with single bytes", async () => {
    await survive("single-bytes", async (session) => {
      await assert.rejects(
        session.call("test.any", [], { deadlineMs: 1_000 }),
        (error) => error instanceof AgentLinkError,
      );
    });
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

  it("is cut off for a flood of changes", async () => {
    await isCutOff(
      await survive("change-flood", async (session) => {
        assert.ok((await watched(session)) > 10_000);
      }),
    );
  });

  it("is cut off for a flood of frames that belong to no reply", async () => {
    await isCutOff(
      await survive("unknown-frames", async (session) => {
        await assert.rejects(
          session.call("test.any", [], { deadlineMs: 20_000 }),
          (error) => error instanceof AgentLinkError && error.kind === "lost",
        );
      }),
    );
  });
});
