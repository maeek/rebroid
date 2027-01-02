import { test, vi, type TestContext } from "vitest";
import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { dial } from "./dial";

const { signal } = new AbortController();

const listen = async (t: TestContext) => {
  const server = createServer((socket) => socket.destroy());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.onTestFinished(() => void server.close());
  return (server.address() as AddressInfo).port;
};

test("refuses an address that turns out to be the host's own", async (t) => {
  const port = await listen(t);
  await assert.rejects(dial("127.0.0.1", port, signal), {
    code: "target_refused",
  });
});

test("connects to the host's own address when it was allowed as that", async (t) => {
  const port = await listen(t);
  const socket = await dial("127.0.0.1", port, signal, true);
  assert.equal(socket.remotePort, port);
  socket.destroy();
});

test("tells a port that nothing listens on", async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  await assert.rejects(dial("127.0.0.1", port, signal), {
    code: "target_unreachable",
    problem: "connection_refused",
  });
});

test("gives up after five seconds", async (t) => {
  const port = await listen(t);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const dialled = dial("127.0.0.1", port, signal);
  vi.advanceTimersByTime(5_000);
  await assert.rejects(dialled, { code: "timeout", problem: "timed_out" });
});

test("stops when the caller has left", async (t) => {
  const port = await listen(t);
  await assert.rejects(dial("127.0.0.1", port, AbortSignal.abort()), {
    code: "target_unreachable",
  });
});
