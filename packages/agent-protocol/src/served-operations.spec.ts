import { strict as assert } from "node:assert";
import { PassThrough, Readable } from "node:stream";
import { describe, it } from "node:test";
import { z } from "zod";
import {
  calledOperation,
  claimForHost,
  type OperationSpec,
  servedOperation,
} from "./operations";
import {
  AgentLinkError,
  type AgentSession,
  OperationFailedError,
  type ServedOperation,
} from "./types";

type Value = Extract<ServedOperation, { run: unknown }>;
type Stream = Extract<ServedOperation, { open: unknown }>;
type Upload = Extract<ServedOperation, { receive: unknown }>;

const args = [z.string(), z.number().optional(), z.string().optional()];
const readSpec: OperationSpec = {
  kind: "read",
  args,
  result: z.object({ hostId: z.string(), readAtMs: z.number() }).nullable(),
  agentTime: "readAtMs",
  deadlineMs: 1_000,
};
const changeSpec: OperationSpec = {
  kind: "change",
  args,
  result: z.undefined(),
  deadlineMs: 2_000,
};
const duplexSpec: OperationSpec = { kind: "duplex", args, deadlineMs: 3_000 };
const uploadSpec: OperationSpec = { kind: "upload", args };

describe("a served operation", () => {
  const isOwn = (first: unknown) => first === "h1";
  const { signal } = new AbortController();

  /** The operation, and what its method was called with. */
  const served = (spec: OperationSpec, result?: unknown) => {
    const calls: unknown[][] = [];
    const operation = servedOperation(
      spec,
      (...parameters) => {
        calls.push(parameters);
        return Promise.resolve(result);
      },
      isOwn,
    );
    return { operation, calls };
  };

  it("takes only the arguments of its own host", () => {
    for (const spec of [readSpec, changeSpec, duplexSpec, uploadSpec]) {
      const operation = served(spec).operation as Value;
      assert.equal(operation.kind, spec.kind);
      const accepts = (input: unknown) =>
        operation.input.safeParse(input).success;
      assert.ok(accepts(["h1"]));
      assert.ok(accepts(["h1", 1, "a"]));
      assert.ok(!accepts(["h2"]));
      assert.ok(!accepts([]));
      assert.ok(!accepts(["h1", "1"]));
      assert.ok(!accepts(["h1", 1, "a", "b"]));
    }
  });

  it("puts the signal in its place when arguments were left out", async () => {
    const value = served(readSpec, "result");
    const run = (value.operation as Value).run(["h1"], signal);
    assert.equal(await run, "result");
    assert.deepEqual(value.calls, [["h1", undefined, undefined, signal]]);

    const stream = new PassThrough();
    const console_ = served(duplexSpec, { stream, transport: "local" });
    const open = (console_.operation as Stream).open(["h1", 1], signal);
    assert.equal(await open, stream);
    assert.deepEqual(console_.calls, [["h1", 1, undefined, signal]]);

    const body = Readable.from([]);
    const upload = served(uploadSpec);
    await (upload.operation as Upload).receive(["h1"], body, signal);
    assert.equal(upload.calls[0]?.length, 5);
    assert.equal(upload.calls[0]?.[3], body);
    assert.equal(upload.calls[0]?.[4], signal);
  });
});

describe("a called operation", () => {
  type Sent = { name: string; args: readonly unknown[]; options: object };

  /** The method over a session that answers with `answer`. */
  const called = (
    spec: OperationSpec,
    answer: () => unknown,
    sessionOf?: () => AgentSession,
  ) => {
    const sent: Sent[] = [];
    const send = async (
      name: string,
      given: readonly unknown[],
      options: object,
    ) => {
      sent.push({ name, args: given, options });
      return answer();
    };
    const session: AgentSession = {
      version: "v1",
      address: "127.0.0.1",
      services: ["test"],
      operations: null,
      call: async (...parameters) => ({
        result: await send(...parameters),
        offsetMs: 5,
      }),
      openDuplex: async (...parameters) =>
        (await send(...parameters)) as PassThrough,
      upload: async (name, given, body, options) => {
        await send(name, [...given, body], options);
      },
      watch: () => () => undefined,
    };
    const method = calledOperation({
      name: "test.any",
      spec,
      sessionOf: sessionOf ?? (() => session),
      claim: (value) => claimForHost(value, "h1"),
      errorOf: (error, { kind }) =>
        new Error(`${kind} failed`, { cause: error }),
    });
    return { method, sent };
  };

  it("claims a result for its host and moves its time to this clock", async () => {
    const { signal } = new AbortController();
    const { method, sent } = called(readSpec, () => ({
      hostId: "another",
      readAtMs: 100,
      unknown: 1,
    }));
    assert.deepEqual(await method("h1", undefined, undefined, signal), {
      hostId: "h1",
      readAtMs: 105,
    });
    assert.deepEqual(sent, [
      {
        name: "test.any",
        args: ["h1", undefined, undefined],
        options: { deadlineMs: 1_000, signal },
      },
    ]);
    assert.equal(await called(readSpec, () => null).method("h1"), null);
    assert.equal(
      await called(changeSpec, () => undefined).method("h1"),
      undefined,
    );
  });

  it("opens a stream and sends one", async () => {
    const { signal } = new AbortController();
    const stream = new PassThrough();
    const console_ = called(duplexSpec, () => stream);
    assert.deepEqual(await console_.method("h1", 1, "a", signal), {
      stream,
      transport: "agent",
    });
    assert.deepEqual(console_.sent[0]?.options, { deadlineMs: 3_000, signal });

    const body = Readable.from([]);
    const upload = called(uploadSpec, () => "ignored");
    assert.equal(await upload.method("h1", 1, "a", body, signal), undefined);
    assert.equal(upload.sent[0]?.args[3], body);
    assert.deepEqual(upload.sent[0]?.options, { signal });
  });

  it("fails with the adapter's own error", async () => {
    const isCausedBy =
      (kind: string, matches: (cause: unknown) => boolean) =>
      (error: unknown) =>
        error instanceof Error &&
        error.message === `${kind} failed` &&
        matches(error.cause);
    const unusable = called(readSpec, () => ({ hostId: 1 }));
    await assert.rejects(
      unusable.method("h1"),
      isCausedBy(
        "read",
        (cause) => cause instanceof AgentLinkError && cause.kind === "unusable",
      ),
    );
    const failure = new OperationFailedError({ type: "test", message: "no" });
    const failing = called(uploadSpec, () => {
      throw failure;
    });
    await assert.rejects(
      failing.method("h1", 1, "a", Readable.from([])),
      isCausedBy("upload", (cause) => cause === failure),
    );
  });

  it("leaves the caller's abort and a host that is away as they are", async () => {
    const reason = new Error("the caller left");
    const early = called(changeSpec, () => undefined);
    await assert.rejects(
      early.method("h1", 1, "a", AbortSignal.abort(reason)),
      (error) => error === reason,
    );
    assert.deepEqual(early.sent, []);

    const controller = new AbortController();
    const late = called(changeSpec, () => {
      controller.abort(reason);
      throw new AgentLinkError("lost");
    });
    await assert.rejects(
      late.method("h1", 1, "a", controller.signal),
      (error) => error === reason,
    );

    const away = new Error("away");
    const absent = called(
      readSpec,
      () => null,
      () => {
        throw away;
      },
    );
    await assert.rejects(absent.method("h1"), (error) => error === away);
  });
});
