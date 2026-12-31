import { test, vi, type TestContext } from "vitest";
import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { Readable } from "node:stream";
import { streamRelaySecretHeader } from "@rebroid/core/access/headers";
import type { Dial } from "./dial";
import { RelayError, type RelayErrorCode } from "./relay-error";
import {
  dialLocally,
  GUEST,
  refusalOf,
  startRelay,
  WORKSPACE,
} from "./testing/relay";
import { startSelkies } from "./testing/selkies";
import { MAX_UPLOAD_BYTES } from "./upload-body";

const SESSION_TOKEN = "session-token/with+signs?";
const MASTER_TOKEN = "master-token";
const streamHeaders = {
  "x-target-address": WORKSPACE,
  "x-session-token": SESSION_TOKEN,
};
const tokensBody = (address = WORKSPACE) =>
  JSON.stringify({
    address,
    masterToken: MASTER_TOKEN,
    tokens: { first: { role: "controller" }, second: { role: "viewer" } },
  });

/** A guest that listens for RDP and lets the test hold its first connection. */
const startGuest = async (t: TestContext) => {
  const connections: Socket[] = [];
  const server = createServer((socket) => {
    connections.push(socket);
    socket.on("error", () => undefined);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.onTestFinished(() => {
    server.close();
    for (const socket of connections) socket.destroy();
  });
  return {
    port: (server.address() as AddressInfo).port,
    connection: async () => {
      if (connections.length === 0) await once(server, "connection");
      return connections[0];
    },
  };
};

const failingDial =
  (code: RelayErrorCode): Dial =>
  () =>
    Promise.reject(new RelayError(code));

test("reports its health without the secret", async (t) => {
  const relay = await startRelay(t);
  assert.deepEqual(
    await relay.call("GET", "/v1/health", {
      headers: { [streamRelaySecretHeader]: "" },
    }),
    { status: 200, body: { ok: true, version: "1.2.3" } },
  );
});

for (const [kind, secret] of [
  ["a missing", ""],
  ["a wrong", "test-relay-secreT"],
  ["a longer", "test-relay-secret-and-more"],
]) {
  test(`refuses every route with ${kind} secret`, async (t) => {
    const relay = await startRelay(t);
    const headers = { [streamRelaySecretHeader]: secret };
    const refusal = { status: 401, body: { message: "Unauthorized." } };
    assert.deepEqual(
      await relay.call("PUT", "/v1/workspaces/tokens", {
        headers,
        body: tokensBody(),
      }),
      refusal,
    );
    assert.deepEqual(
      await relay.call("POST", "/v1/workspaces/upload", {
        headers: { ...headers, ...streamHeaders, "x-upload-path": "a.txt" },
        body: "text",
      }),
      refusal,
    );
    assert.deepEqual((await relay.openRdp(GUEST, headers)).refusal, refusal);
    assert.deepEqual(
      (await relay.openRemote(GUEST, 22, headers)).refusal,
      refusal,
    );
    assert.deepEqual(
      await refusalOf(relay.stream({ ...streamHeaders, ...headers })),
      refusal,
    );
    assert.deepEqual(relay.dialled, []);
  });
}

test("refuses an empty secret while its own is not there yet", async (t) => {
  const relay = await startRelay(t, { getSecret: () => "" });
  const headers = { [streamRelaySecretHeader]: "" };
  assert.equal((await relay.openRdp(GUEST, headers)).refusal?.status, 401);
});

test("serves nothing but its routes", async (t) => {
  const relay = await startRelay(t);
  for (const [method, path] of [
    ["GET", "/"],
    ["GET", "/v1/guests/rdp?address=192.168.122.50"],
    ["GET", "/v1/remote/tcp?host=192.168.122.50&port=22"],
    ["GET", "/v1/workspaces/stream"],
    ["POST", "/v1/workspaces/tokens"],
    ["PUT", "/v1/workspaces/upload"],
  ])
    assert.equal((await relay.call(method, path)).status, 404);
  assert.equal(
    (await relay.openRdp(GUEST, { upgrade: "other" })).refusal?.status,
    404,
  );
  assert.deepEqual(relay.dialled, []);
});

test("refuses targets on every route before it connects", async (t) => {
  const relay = await startRelay(t);
  const refusal = { status: 403, body: { code: "target_refused" } };
  for (const address of ["", "guest", "127.0.0.1", "192.168.122.1", WORKSPACE])
    assert.deepEqual((await relay.openRdp(address)).refusal, refusal);
  for (const address of ["127.0.0.1", GUEST, "10.213.4.17"]) {
    const headers = { ...streamHeaders, "x-target-address": address };
    assert.deepEqual(await refusalOf(relay.stream(headers)), refusal);
    assert.deepEqual(
      await relay.call("PUT", "/v1/workspaces/tokens", {
        body: tokensBody(address),
      }),
      refusal,
    );
    assert.deepEqual(
      await relay.call("POST", "/v1/workspaces/upload", {
        headers: { ...headers, "x-upload-path": "a.txt" },
        body: "text",
      }),
      refusal,
    );
  }
  assert.deepEqual(relay.dialled, []);
});

for (const [code, status] of [
  ["target_refused", 403],
  ["target_unreachable", 502],
  ["timeout", 504],
] as const) {
  test(`passes on that connecting failed with ${code}`, async (t) => {
    const relay = await startRelay(t, { dial: failingDial(code) });
    const refusal = { status, body: { code } };
    assert.deepEqual((await relay.openRdp(GUEST)).refusal, refusal);
    assert.deepEqual(await refusalOf(relay.stream(streamHeaders)), refusal);
    assert.deepEqual(
      await relay.call("PUT", "/v1/workspaces/tokens", { body: tokensBody() }),
      refusal,
    );
  });
}

test("copies bytes between the caller and port 3389 of the guest", async (t) => {
  const guest = await startGuest(t);
  const relay = await startRelay(t, { dial: dialLocally(guest.port) });
  const { socket } = await relay.openRdp(GUEST);
  assert.ok(socket);
  assert.deepEqual(relay.dialled, [`${GUEST}:3389`]);

  const connection = await guest.connection();
  const request = Buffer.from([3, 0, 0, 19, 0xff]);
  socket.write(request);
  assert.deepEqual((await once(connection, "data"))[0], request);
  connection.write("answer");
  assert.equal(String((await once(socket, "data"))[0]), "answer");
});

test("closes the guest's connection when the caller goes", async (t) => {
  const guest = await startGuest(t);
  const relay = await startRelay(t, { dial: dialLocally(guest.port) });
  const { socket } = await relay.openRdp(GUEST);
  const connection = await guest.connection();
  connection.resume();
  const started = performance.now();
  socket?.destroy();
  await once(connection, "close");
  assert.ok(performance.now() - started < 1_000);
});

test("closes the caller's connection when the guest goes", async (t) => {
  const guest = await startGuest(t);
  const relay = await startRelay(t, { dial: dialLocally(guest.port) });
  const { socket } = await relay.openRdp(GUEST);
  assert.ok(socket);
  socket.resume();
  const started = performance.now();
  (await guest.connection()).destroy();
  await once(socket, "close");
  assert.ok(performance.now() - started < 1_000);
});

for (const [share, places] of [
  ["machines", 128],
  ["remote", 64],
] as const) {
  test(`opens at most ${places} streams of the share ${share} at a time`, async (t) => {
    const guest = await startGuest(t);
    const relay = await startRelay(t, { dial: dialLocally(guest.port) });
    const openers = {
      machines: () => relay.openRdp(GUEST),
      remote: () => relay.openRemote(GUEST, 22),
    };
    const open = openers[share];
    const openOther = openers[share === "remote" ? "machines" : "remote"];
    const opened: Socket[] = [];
    for (let count = 0; count < places; count += 1) {
      const { socket } = await open();
      assert.ok(socket);
      opened.push(socket);
    }
    const busy = { status: 503, body: { code: "busy" } };
    assert.deepEqual((await open()).refusal, busy);
    if (share === "machines")
      assert.deepEqual(await refusalOf(relay.stream(streamHeaders)), busy);
    assert.ok((await openOther()).socket);

    const connection = await guest.connection();
    connection.resume();
    opened[0].destroy();
    await once(connection, "close");
    // The place is free once both of the relay's sockets have closed.
    let freed = await open();
    while (!freed.socket) freed = await open();
  });
}

test("copies bytes between the caller and a port of a remote host", async (t) => {
  const host = await startGuest(t);
  const relay = await startRelay(t, { dial: dialLocally(host.port) });
  const { socket } = await relay.openRemote("fd00::5", 5901);
  assert.ok(socket);
  assert.deepEqual(relay.dialled, ["fd00::5:5901"]);
  (await host.connection()).write("RFB");
  assert.equal(String((await once(socket, "data"))[0]), "RFB");
});

test("looks a remote host's name up once and dials its addresses", async (t) => {
  const host = await startGuest(t);
  const asked: string[] = [];
  const relay = await startRelay(t, {
    dial: dialLocally(host.port),
    lookUp: async (name) => {
      asked.push(name);
      return ["127.0.0.1", "172.17.0.2", "192.168.1.40", "192.168.1.41"];
    },
  });
  assert.ok((await relay.openRemote("pc.example.com", 22)).socket);
  assert.deepEqual(asked, ["pc.example.com"]);
  assert.deepEqual(relay.dialled, ["192.168.1.40:22"]);
});

test("refuses remote hosts before it connects, all in the same way", async (t) => {
  const relay = await startRelay(t, {
    lookUp: async (name) => {
      if (name === "unknown") throw new Error("ENOTFOUND");
      return ["127.0.0.1", "::1"];
    },
  });
  const refusal = { status: 403, body: { code: "target_refused" } };
  for (const host of [
    "",
    "http://pc",
    "unknown",
    "localhost",
    "192.168.122.1",
    "172.17.0.2",
    WORKSPACE,
  ])
    assert.deepEqual((await relay.openRemote(host, 22)).refusal, refusal);
  assert.deepEqual(relay.dialled, []);
});

test("refuses a port that is none", async (t) => {
  const relay = await startRelay(t);
  for (const port of ["", "0", "65536", "022", "-1", "2.5", "ssh"])
    assert.equal((await relay.openRemote(GUEST, port)).refusal?.status, 400);
  assert.deepEqual(relay.dialled, []);
});

for (const code of ["target_unreachable", "timeout"] as const) {
  test(`says only that a remote host did not answer after ${code}`, async (t) => {
    const relay = await startRelay(t, { dial: failingDial(code) });
    assert.deepEqual((await relay.openRemote(GUEST, 22)).refusal, {
      status: 502,
      body: { code: "target_unreachable" },
    });
  });
}

test("sets the session tokens of a workspace", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  assert.deepEqual(
    await relay.call("PUT", "/v1/workspaces/tokens", { body: tokensBody() }),
    { status: 204, body: null },
  );
  assert.deepEqual(relay.dialled, [`${WORKSPACE}:3000`]);
  const [{ method, url, headers, body }] = selkies.requests;
  assert.equal(`${method} ${url}`, "POST /api/tokens");
  assert.equal(headers.authorization, `Bearer ${MASTER_TOKEN}`);
  assert.equal(headers[streamRelaySecretHeader], undefined);
  assert.deepEqual(JSON.parse(body), {
    first: { role: "controller", slot: null },
    second: { role: "viewer", slot: null },
  });
});

for (const [kind, body, status] of [
  ["no JSON", "{", 400],
  [
    "an unknown role",
    JSON.stringify({
      address: WORKSPACE,
      masterToken: MASTER_TOKEN,
      tokens: { first: { role: "owner" } },
    }),
    400,
  ],
  [
    "a master token with a line break",
    JSON.stringify({
      address: WORKSPACE,
      masterToken: "a\r\nx: y",
      tokens: {},
    }),
    400,
  ],
  ["a body that is too large", " ".repeat(70_000), 413],
] as const) {
  test(`refuses session tokens with ${kind}`, async (t) => {
    const relay = await startRelay(t);
    const reply = await relay.call("PUT", "/v1/workspaces/tokens", { body });
    assert.equal(reply.status, status);
    assert.deepEqual(relay.dialled, []);
  });
}

test("opens a workspace's stream with its path, origin and token", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  const accepted = selkies.nextStream();
  const caller = relay.stream(streamHeaders);
  await Promise.all([once(caller, "open"), accepted]);

  assert.deepEqual(relay.dialled, [`${WORKSPACE}:3000`]);
  const [{ url, headers }] = selkies.requests;
  assert.equal(url, "/api/websockets");
  assert.equal(headers.host, `${WORKSPACE}:3000`);
  assert.equal(headers.origin, "https://stream.rebroid.internal");
  assert.deepEqual(headers["sec-websocket-protocol"]?.split(/, ?/), [
    "selkies",
    `selkies.token.${Buffer.from(SESSION_TOKEN).toString("base64url")}`,
  ]);
  assert.equal(headers["sec-websocket-extensions"], undefined);
  assert.equal(headers["x-session-token"], undefined);
  assert.equal(headers[streamRelaySecretHeader], undefined);
});

test("keeps text and binary messages apart, and loses no early one", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  const accepted = selkies.nextStream().then((stream) => {
    stream.send("early text");
    return stream;
  });
  const caller = relay.stream(streamHeaders);
  const [early, earlyIsBinary] = await once(caller, "message");
  assert.equal(String(early), "early text");
  assert.equal(earlyIsBinary, false);

  const workspace = await accepted;
  workspace.send(Buffer.from([1, 2, 3]));
  assert.deepEqual(await once(caller, "message"), [
    Buffer.from([1, 2, 3]),
    true,
  ]);
  caller.send("typed");
  assert.deepEqual(await once(workspace, "message"), [
    Buffer.from("typed"),
    false,
  ]);
  caller.send(Buffer.from([4]));
  assert.deepEqual(await once(workspace, "message"), [Buffer.from([4]), true]);
});

test("refuses the caller when the workspace refuses the token", async (t) => {
  const selkies = await startSelkies(t, {
    refuseStream: "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n",
  });
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  assert.deepEqual(await refusalOf(relay.stream(streamHeaders)), {
    status: 502,
    body: { code: "upstream_refused" },
  });
});

test("never follows a redirect", async (t) => {
  const selkies = await startSelkies(t, {
    respond: (response) =>
      response.writeHead(307, { location: "/elsewhere" }).end(),
    refuseStream:
      "HTTP/1.1 302 Found\r\nLocation: /elsewhere\r\nContent-Length: 0\r\n\r\n",
  });
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  const refusal = { status: 502, body: { code: "upstream_refused" } };
  assert.deepEqual(await refusalOf(relay.stream(streamHeaders)), refusal);
  assert.deepEqual(
    await relay.call("PUT", "/v1/workspaces/tokens", { body: tokensBody() }),
    refusal,
  );
  assert.deepEqual(
    await relay.call("POST", "/v1/workspaces/upload", {
      headers: { ...streamHeaders, "x-upload-path": "a.txt" },
      body: "text",
    }),
    refusal,
  );
  assert.deepEqual(
    selkies.requests.map(({ url }) => url),
    ["/api/websockets", "/api/tokens", "/api/upload"],
  );
});

test("gives up on a workspace that does not answer", async (t) => {
  const selkies = await startSelkies(t, { respond: () => undefined });
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const seen = selkies.nextRequest();
  const reply = relay.call("PUT", "/v1/workspaces/tokens", {
    body: tokensBody(),
  });
  await seen;
  vi.advanceTimersByTime(10_000);
  assert.deepEqual(await reply, { status: 504, body: { code: "timeout" } });
});

test("closes both ends after a message that is too large", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  const accepted = selkies.nextStream();
  const caller = relay.stream(streamHeaders);
  let received = 0;
  caller.on("message", () => (received += 1));
  const workspace = await accepted;
  const closed = Promise.all(
    [caller, workspace].map(
      (end) => new Promise((resolve) => end.once("close", resolve)),
    ),
  );
  workspace.send(Buffer.alloc(8 * 1024 * 1024 + 1));
  await closed;
  assert.equal(received, 0);
});

for (const leaving of ["caller", "workspace"] as const) {
  test(`closes both ends when the ${leaving} breaks off`, async (t) => {
    const selkies = await startSelkies(t);
    const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
    const accepted = selkies.nextStream();
    const caller = relay.stream(streamHeaders);
    const [workspace] = await Promise.all([accepted, once(caller, "open")]);
    const ends = { caller, workspace };
    const staying = leaving === "caller" ? workspace : caller;
    const started = performance.now();
    ends[leaving].terminate();
    await once(staying, "close");
    assert.ok(performance.now() - started < 1_000);
  });
}

test("streams an upload with its token and path and no other header", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  const reply = await relay.call("POST", "/v1/workspaces/upload", {
    headers: {
      ...streamHeaders,
      "x-upload-path": "Pictures/%C5%BC%C3%B3%C5%82w.txt",
      "x-other": "value",
      cookie: "session=1",
    },
    body: Readable.from(["one ", "two ", "three"]),
  });
  assert.deepEqual(reply, { status: 204, body: null });
  const [{ method, url, headers, body }] = selkies.requests;
  assert.equal(`${method} ${url}`, "POST /api/upload");
  assert.equal(body, "one two three");
  assert.equal(headers.authorization, `Bearer ${SESSION_TOKEN}`);
  assert.equal(headers["x-upload-path"], "Pictures/%C5%BC%C3%B3%C5%82w.txt");
  assert.deepEqual(Object.keys(headers).sort(), [
    "authorization",
    "connection",
    "host",
    "transfer-encoding",
    "x-upload-path",
  ]);
});

for (const [kind, path] of [
  ["no path", ""],
  ["a path that is too long", "a".repeat(12_289)],
  ["a tab in its path", "a\tb"],
  ["an encoded line break in its path", "a%0Ab"],
]) {
  test(`refuses an upload with ${kind}`, async (t) => {
    const relay = await startRelay(t);
    const reply = await relay.call("POST", "/v1/workspaces/upload", {
      headers: { ...streamHeaders, "x-upload-path": path },
      body: "text",
    });
    assert.equal(reply.status, 400);
    assert.deepEqual(relay.dialled, []);
  });
}

test("refuses an upload that announces too many bytes", async (t) => {
  const relay = await startRelay(t);
  const reply = await relay.call("POST", "/v1/workspaces/upload", {
    headers: {
      ...streamHeaders,
      "x-upload-path": "a.bin",
      "content-length": String(MAX_UPLOAD_BYTES + 1),
    },
    body: "x",
  });
  assert.equal(reply.status, 413);
  assert.deepEqual(relay.dialled, []);
});

test("stops an upload that grows past the limit", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  const piece = Buffer.alloc(1024 * 1024);
  const reply = await relay.call("POST", "/v1/workspaces/upload", {
    headers: { ...streamHeaders, "x-upload-path": "a.bin" },
    body: Readable.from(
      (function* () {
        for (let count = 0; count < 65; count += 1) yield piece;
      })(),
    ),
  });
  assert.equal(reply.status, 413);
});

test("logs no token, and addresses only at debug", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  await relay.call("PUT", "/v1/workspaces/tokens", { body: tokensBody() });
  await relay.call("POST", "/v1/workspaces/upload", {
    headers: { ...streamHeaders, "x-upload-path": "a.txt" },
    body: "text",
  });
  const accepted = selkies.nextStream();
  const caller = relay.stream(streamHeaders);
  const workspace = await accepted;
  caller.terminate();
  await once(workspace, "close");
  await relay.openRdp("127.0.0.1");

  assert.ok(relay.logged.some(({ line }) => line.includes(WORKSPACE)));
  for (const { level, line } of relay.logged) {
    assert.equal(level, "debug");
    for (const token of [SESSION_TOKEN, MASTER_TOKEN, "first", "second"])
      assert.ok(!line.includes(token));
  }
});

const readHeaders = {
  "x-target-address": WORKSPACE,
  "x-session-token": MASTER_TOKEN,
};

for (const [route, asked] of [
  ["/v1/workspaces/screenshot", "/api/screenshot"],
  ["/v1/workspaces/files", "/api/file-manager/browse?path="],
  [
    "/v1/workspaces/files?path=a%2Fb%26c",
    "/api/file-manager/browse?path=a%2Fb%26c",
  ],
  [
    "/v1/workspaces/file?path=a%2Fb%3Fc%23%25.txt",
    "/api/files/a/b%3Fc%23%25.txt",
  ],
]) {
  test(`reads ${asked} of a workspace`, async (t) => {
    const selkies = await startSelkies(t, {
      respond: (response) => response.end('"content"'),
    });
    const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
    assert.deepEqual(await relay.call("GET", route, { headers: readHeaders }), {
      status: 200,
      body: "content",
    });
    assert.deepEqual(relay.dialled, [`${WORKSPACE}:3000`]);
    const [{ method, url, headers }] = selkies.requests;
    assert.deepEqual(
      [method, url, headers.authorization],
      ["GET", asked, `Bearer ${MASTER_TOKEN}`],
    );
  });
}

for (const [status, answered, code] of [
  [404, 404, "not_found"],
  [301, 404, "not_found"],
  [403, 502, "upstream_refused"],
  [500, 502, "upstream_refused"],
] as const) {
  test(`says ${code} when a workspace answers a read with ${status}`, async (t) => {
    const selkies = await startSelkies(t, {
      respond: (response) =>
        response.writeHead(status, { location: "/api/files/a/" }).end("words"),
    });
    const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
    assert.deepEqual(
      await relay.call("GET", "/v1/workspaces/file?path=a", {
        headers: readHeaders,
      }),
      { status: answered, body: { code } },
    );
    assert.equal(selkies.requests.length, 1);
  });
}

test("reads no file outside the folder a workspace shares", async (t) => {
  const relay = await startRelay(t);
  for (const path of ["../a", "a/../../b", ".", "a%0Ab", "a".repeat(4_097)])
    for (const route of ["file", "files"])
      assert.equal(
        (
          await relay.call("GET", `/v1/workspaces/${route}?path=${path}`, {
            headers: readHeaders,
          })
        ).status,
        400,
      );
  assert.deepEqual(relay.dialled, []);
});

test("reads nothing without the secret or from another address", async (t) => {
  const relay = await startRelay(t);
  for (const route of ["screenshot", "files", "file?path=a"]) {
    const path = `/v1/workspaces/${route}`;
    const unauthorized = { ...readHeaders, [streamRelaySecretHeader]: "" };
    const elsewhere = { ...readHeaders, "x-target-address": GUEST };
    assert.equal(
      (await relay.call("GET", path, { headers: unauthorized })).status,
      401,
    );
    assert.equal(
      (await relay.call("GET", path, { headers: elsewhere })).status,
      403,
    );
  }
  assert.deepEqual(relay.dialled, []);
});

test("breaks off when a workspace does not finish a file", async (t) => {
  const selkies = await startSelkies(t, {
    respond: (response) => {
      response.writeHead(200, { "content-length": "100" });
      response.write("part", () => response.destroy());
    },
  });
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  await assert.rejects(
    relay.call("GET", "/v1/workspaces/file?path=a", { headers: readHeaders }),
  );
});

const INPUT_TOKEN = "input-token";
const inputHeaders = {
  "x-target-address": WORKSPACE,
  "x-session-token": INPUT_TOKEN,
};
const done = '{"result":"ok","change_counter":4}';

for (const [input, asked] of [
  [
    { kind: "move", x: 3, y: 4 },
    { action: "mouse_move", coordinate: [3, 4] },
  ],
  [{ kind: "hold" }, { action: "left_mouse_down" }],
  [{ kind: "release" }, { action: "left_mouse_up" }],
  [
    { kind: "click", x: 3, y: 4, button: "left", clicks: 1 },
    { action: "left_click", coordinate: [3, 4] },
  ],
  [
    { kind: "click", x: 3, y: 4, button: "left", clicks: 3 },
    { action: "triple_click", coordinate: [3, 4] },
  ],
  [
    { kind: "click", x: 3, y: 4, button: "right", clicks: 1 },
    { action: "right_click", coordinate: [3, 4] },
  ],
  [
    { kind: "scroll", x: 3, y: 4, direction: "down", notches: 5 },
    {
      action: "scroll",
      coordinate: [3, 4],
      scroll_direction: "down",
      scroll_amount: 5,
    },
  ],
  [
    { kind: "type", text: "zażółć" },
    { action: "type", text: "zażółć" },
  ],
  [
    {
      kind: "press",
      modifiers: ["ControlLeft", "AltRight"],
      key: { code: "Digit5" },
    },
    { action: "key", text: "ctrl+ralt+5" },
  ],
  [
    { kind: "press", modifiers: [], key: { code: "ArrowUp" } },
    { action: "key", text: "up" },
  ],
  [
    { kind: "press", modifiers: ["MetaLeft"], key: { character: "+" } },
    { action: "key", text: "super+plus" },
  ],
]) {
  test(`does ${JSON.stringify(input)} in a workspace`, async (t) => {
    const selkies = await startSelkies(t, {
      respond: (response) => response.end(done),
    });
    const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
    const { status } = await relay.call("POST", "/v1/workspaces/input", {
      headers: inputHeaders,
      body: JSON.stringify(input),
    });
    assert.equal(status, 204);
    const [{ method, url, headers, body }] = selkies.requests;
    assert.deepEqual(
      [method, url, headers.authorization],
      ["POST", "/api/computer-use", `Bearer ${INPUT_TOKEN}`],
    );
    assert.deepEqual(JSON.parse(body), asked);
  });
}

for (const [status, body, answered, code] of [
  [200, '{"error":"no display"}', 502, "upstream_refused"],
  [200, "no JSON", 502, "upstream_refused"],
  [200, `"${"a".repeat(70_000)}"`, 502, "upstream_refused"],
  [400, "{}", 502, "upstream_refused"],
  [401, "{}", 404, "not_found"],
  [404, "{}", 404, "not_found"],
  [503, '{"error":"busy"}', 503, "busy"],
] as const) {
  test(`says ${code} when a workspace answers an input with ${status} ${body.slice(0, 24)}`, async (t) => {
    const selkies = await startSelkies(t, {
      respond: (response) => response.writeHead(status).end(body),
    });
    const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
    assert.deepEqual(
      await relay.call("POST", "/v1/workspaces/input", {
        headers: inputHeaders,
        body: '{"kind":"hold"}',
      }),
      { status: answered, body: { code } },
    );
  });
}

test("gives the input of a workspace to one of its tokens", async (t) => {
  const selkies = await startSelkies(t);
  const relay = await startRelay(t, { dial: dialLocally(selkies.port) });
  await relay.call("PUT", "/v1/workspaces/tokens", {
    body: JSON.stringify({
      address: WORKSPACE,
      masterToken: MASTER_TOKEN,
      tokens: {
        run: { role: "controller", holdsInput: true },
        first: { role: "controller" },
      },
    }),
  });
  assert.deepEqual(JSON.parse(selkies.requests[0].body), {
    run: { role: "controller", slot: null, mk_control: true },
    first: { role: "controller", slot: null },
  });
});

test("sends a workspace no input that it does not know, and none elsewhere", async (t) => {
  const relay = await startRelay(t);
  const send = (body: string, headers: Record<string, string> = inputHeaders) =>
    relay.call("POST", "/v1/workspaces/input", { headers, body });
  for (const body of ['{"kind":"screenshot"}', '{"action":"type"}', "{"])
    assert.equal((await send(body)).status, 400);
  const hold = '{"kind":"hold"}';
  assert.equal(
    (await send(hold, { ...inputHeaders, "x-target-address": GUEST })).status,
    403,
  );
  assert.equal(
    (await send(hold, { ...inputHeaders, [streamRelaySecretHeader]: "" }))
      .status,
    401,
  );
  assert.deepEqual(relay.dialled, []);
});
