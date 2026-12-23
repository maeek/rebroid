import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import test, { type TestContext } from "node:test";
import { dial } from "./dial";

const { signal } = new AbortController();

const listen = async (t: TestContext) => {
  const server = createServer((socket) => socket.destroy());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return (server.address() as AddressInfo).port;
};

test("refuses an address that turns out to be the host's own", async (t) => {
  const port = await listen(t);
  await assert.rejects(dial("127.0.0.1", port, signal), {
    code: "target_refused",
  });
});

test("says that nothing listens at the address", async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  await assert.rejects(dial("127.0.0.1", port, signal), {
    code: "target_unreachable",
  });
});

test("gives up after five seconds", async (t) => {
  const port = await listen(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const dialled = dial("127.0.0.1", port, signal);
  t.mock.timers.tick(5_000);
  await assert.rejects(dialled, { code: "timeout" });
});

test("stops when the caller has left", async (t) => {
  const port = await listen(t);
  await assert.rejects(dial("127.0.0.1", port, AbortSignal.abort()), {
    code: "target_unreachable",
  });
});
