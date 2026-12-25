import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RfbAuthenticationError,
  RfbProtocolError,
  RfbRefusedError,
  RfbStreamClosedError,
  RfbUnsupportedSecurityError,
} from "./errors";
import {
  downstreamHandshake,
  upstreamHandshake,
  upstreamInitHandshake,
  upstreamSecurityHandshake,
} from "./handshake";
import { encodeKeyEvent } from "./messages";
import { readExact } from "./reader";
import { createDuplexPair, createFakeRfbServer } from "./testing";

const versions = ["3.3", "3.7", "3.8"] as const;

describe("upstreamHandshake", () => {
  for (const version of versions) {
    describe(`RFB ${version}`, () => {
      it("connects with security None and returns ServerInit parsed and raw", async () => {
        const server = createFakeRfbServer({
          version,
          width: 800,
          height: 600,
          name: "vm one",
        });
        const stream = server.connect();
        const result = await upstreamHandshake(stream, { shared: true });
        assert.equal(result.version, version);
        assert.equal(result.security, "none");
        assert.equal(result.serverInit.width, 800);
        assert.equal(result.serverInit.height, 600);
        assert.equal(result.serverInit.name, "vm one");
        assert.equal(result.serverInit.pixelFormat.bitsPerPixel, 32);
        assert.equal(result.serverInitBytes.length, 24 + "vm one".length);
        assert.equal(result.serverInitBytes.readUInt16BE(0), 800);
        assert.deepEqual(server.clientInits, [true]);
        stream.destroy();
      });

      it("authenticates with VNC Authentication", async () => {
        const server = createFakeRfbServer({ version, password: "secret" });
        const stream = server.connect();
        const result = await upstreamHandshake(stream, {
          shared: false,
          password: "secret",
        });
        assert.equal(result.security, "vnc");
        assert.deepEqual(server.authResults, ["ok"]);
        assert.deepEqual(server.clientInits, [false]);
        stream.destroy();
      });

      it("rejects a wrong password", async () => {
        const server = createFakeRfbServer({ version, password: "secret" });
        const stream = server.connect();
        await assert.rejects(
          upstreamHandshake(stream, { shared: true, password: "wrong" }),
          (error: unknown) =>
            error instanceof RfbAuthenticationError &&
            error.code === "rejected" &&
            error.reason ===
              (version === "3.8" ? "Authentication failed" : undefined),
        );
        assert.deepEqual(server.authResults, ["failed"]);
        assert.deepEqual(server.clientInits, []);
        stream.destroy();
      });

      it("fails clearly when the server needs a password and none was given", async () => {
        const server = createFakeRfbServer({ version, password: "secret" });
        const stream = server.connect();
        await assert.rejects(
          upstreamHandshake(stream, { shared: true }),
          (error: unknown) =>
            error instanceof RfbAuthenticationError &&
            error.code === "password_required",
        );
        stream.destroy();
      });

      it("ignores a password the server does not ask for", async () => {
        const server = createFakeRfbServer({ version });
        const stream = server.connect();
        const result = await upstreamHandshake(stream, {
          shared: true,
          password: "unused",
        });
        assert.equal(result.security, "none");
        stream.destroy();
      });

      it("reports unsupported security types", async () => {
        const server = createFakeRfbServer({
          version,
          securityTypes: [19, 20],
        });
        const stream = server.connect();
        await assert.rejects(
          upstreamHandshake(stream, { shared: true }),
          (error: unknown) =>
            error instanceof RfbUnsupportedSecurityError &&
            error.offered.join() === (version === "3.3" ? "19" : "19,20"),
        );
        stream.destroy();
      });

      it("reports a refusal with its reason", async () => {
        const server = createFakeRfbServer({ version, securityTypes: [] });
        const stream = server.connect();
        await assert.rejects(
          upstreamHandshake(stream, { shared: true }),
          (error: unknown) =>
            error instanceof RfbRefusedError && error.reason === "none",
        );
        stream.destroy();
      });
    });
  }

  it("prefers None when the server offers both", async () => {
    const server = createFakeRfbServer({
      securityTypes: [2, 1],
      password: "x",
    });
    const stream = server.connect();
    const result = await upstreamHandshake(stream, { shared: true });
    assert.equal(result.security, "none");
    stream.destroy();
  });

  it("answers 3.8 to a server newer than 3.8 and 3.3 to 3.4 to 3.6", async () => {
    for (const [announced, expected] of [
      ["RFB 003.889\n", "RFB 003.008\n"],
      ["RFB 003.005\n", "RFB 003.003\n"],
    ] as const) {
      const [client, server] = createDuplexPair();
      server.write(announced);
      const pending = upstreamHandshake(client, { shared: true });
      assert.equal((await readExact(server, 12)).toString(), expected);
      client.destroy();
      await assert.rejects(pending, RfbStreamClosedError);
    }
  });

  it("rejects a peer that does not speak RFB or speaks another major version", async () => {
    for (const hello of [
      "HTTP/1.1 400\r\n",
      "RFB 004.001\n",
      "RFB 003.002\n",
    ]) {
      const [client, server] = createDuplexPair();
      server.write(hello);
      await assert.rejects(
        upstreamHandshake(client, { shared: true }),
        RfbProtocolError,
        hello,
      );
    }
  });

  it("rejects when the stream ends mid-handshake", async () => {
    const [client, server] = createDuplexPair();
    server.write("RFB 003.008\n");
    server.end();
    await assert.rejects(
      upstreamHandshake(client, { shared: true }),
      RfbStreamClosedError,
    );
  });

  it("stops when the signal aborts", async () => {
    const [client] = createDuplexPair();
    const controller = new AbortController();
    const pending = upstreamHandshake(client, {
      shared: true,
      signal: controller.signal,
    });
    controller.abort(new Error("timed out"));
    await assert.rejects(pending, /timed out/);
    await assert.rejects(
      upstreamHandshake(client, { shared: true, signal: controller.signal }),
      /timed out/,
    );
  });

  it("leaves bytes that follow ServerInit in the stream", async () => {
    const server = createFakeRfbServer();
    const stream = server.connect();
    const pending = upstreamHandshake(stream, { shared: true });
    await server.waitForClients();
    server.sendDesktopSize(10, 20);
    await pending;
    const update = await readExact(stream, 4 + 12);
    assert.equal(update[0], 0);
    assert.equal(update.readInt32BE(4 + 8), -223);
    stream.destroy();
  });
});

describe("upstreamSecurityHandshake and upstreamInitHandshake", () => {
  for (const version of versions) {
    it(`runs security first and init after it, with a password (RFB ${version})`, async () => {
      const server = createFakeRfbServer({ version, password: "secret" });
      const stream = server.connect();
      const security = await upstreamSecurityHandshake(stream, {
        password: "secret",
      });
      assert.deepEqual(security, { version, security: "vnc" });
      assert.deepEqual(server.authResults, ["ok"]);
      assert.deepEqual(server.clientInits, []);
      const init = await upstreamInitHandshake(stream, { shared: true });
      assert.equal(init.serverInit.width, server.width);
      assert.deepEqual(server.clientInits, [true]);
      stream.destroy();
    });

    it(`runs both phases without a password (RFB ${version})`, async () => {
      const server = createFakeRfbServer({ version });
      const stream = server.connect();
      assert.deepEqual(await upstreamSecurityHandshake(stream), {
        version,
        security: "none",
      });
      assert.deepEqual(server.clientInits, []);
      await upstreamInitHandshake(stream, { shared: false });
      assert.deepEqual(server.clientInits, [false]);
      stream.destroy();
    });
  }

  it("asks for the password only when the server wants one", async () => {
    let asked = 0;
    const password = () => {
      asked += 1;
      return Promise.resolve("secret");
    };
    const open = createFakeRfbServer().connect();
    await upstreamSecurityHandshake(open, { password });
    open.destroy();
    assert.equal(asked, 0);

    const server = createFakeRfbServer({ password: "secret" });
    const stream = server.connect();
    await upstreamSecurityHandshake(stream, { password });
    stream.destroy();
    assert.equal(asked, 1);
    assert.deepEqual(server.authResults, ["ok"]);
  });

  it("fails with what the question for the password failed with", async () => {
    const server = createFakeRfbServer({ password: "secret" });
    const stream = server.connect();
    await assert.rejects(
      upstreamSecurityHandshake(stream, {
        password: () => Promise.reject(new Error("nobody answered")),
      }),
      { message: "nobody answered" },
    );
    stream.destroy();
    assert.deepEqual(server.authResults, []);
  });

  it("fails the security phase on a wrong password, a missing one and an unsupported type", async () => {
    const wrong = createFakeRfbServer({ password: "right" }).connect();
    await assert.rejects(
      upstreamSecurityHandshake(wrong, { password: "wrong" }),
      RfbAuthenticationError,
    );
    wrong.destroy();
    const missing = createFakeRfbServer({ password: "right" }).connect();
    await assert.rejects(
      upstreamSecurityHandshake(missing),
      RfbAuthenticationError,
    );
    missing.destroy();
    const veNCrypt = createFakeRfbServer({ securityTypes: [19] }).connect();
    await assert.rejects(
      upstreamSecurityHandshake(veNCrypt),
      RfbUnsupportedSecurityError,
    );
    veNCrypt.destroy();
  });
});

describe("downstreamHandshake", () => {
  /** Starts the handshake and has the viewer answer the version string. */
  const startViewer = async (answer?: string) => {
    const [server, client] = createDuplexPair();
    const pending = downstreamHandshake(server);
    const offered = await readExact(client, 12);
    client.write(answer ?? offered);
    return { server, client, pending, offered };
  };

  it("offers 3.8 and None only, sends SecurityResult OK and reads ClientInit", async () => {
    const { client, pending, offered } = await startViewer();
    assert.equal(offered.toString(), "RFB 003.008\n");
    assert.deepEqual([...(await readExact(client, 2))], [1, 1]);
    client.write(Buffer.from([1]));
    assert.deepEqual([...(await readExact(client, 4))], [0, 0, 0, 0]);
    client.write(Buffer.from([1]));
    assert.deepEqual(await pending, { shared: true });
  });

  it("reports the viewer's shared flag", async () => {
    const { client, pending } = await startViewer();
    await readExact(client, 2);
    client.write(Buffer.from([1, 0]));
    assert.deepEqual(await pending, { shared: false });
  });

  it("keeps messages sent right behind ClientInit", async () => {
    const { server, client, pending } = await startViewer();
    await readExact(client, 2);
    client.write(
      Buffer.concat([Buffer.from([1, 1]), encodeKeyEvent(true, 65)]),
    );
    await pending;
    assert.deepEqual(await readExact(server, 8), encodeKeyEvent(true, 65));
  });

  it("rejects a viewer that answers another version", async () => {
    for (const answer of ["RFB 003.003\n", "RFB 003.007\n", "RFB 003.889\n"]) {
      const { pending } = await startViewer(answer);
      await assert.rejects(
        pending,
        (error: unknown) =>
          error instanceof RfbProtocolError &&
          error.code === "unsupported_version",
      );
    }
  });

  it("rejects a viewer that picks a security type it was not offered", async () => {
    const { client, pending } = await startViewer();
    await readExact(client, 2);
    client.write(Buffer.from([2]));
    await assert.rejects(pending, RfbProtocolError);
  });

  it("rejects when the viewer disconnects first", async () => {
    const { client, pending } = await startViewer();
    client.destroy();
    await assert.rejects(pending, RfbStreamClosedError);
  });
});

describe("both handshakes", () => {
  it("lets a pipe bring a viewer to a server and forward ServerInit unchanged", async () => {
    const fake = createFakeRfbServer({ password: "pw", name: "console" });
    const upstream = fake.connect();
    const [pipeSide, viewer] = createDuplexPair();

    const up = await upstreamHandshake(upstream, {
      shared: true,
      password: "pw",
    });
    const viewerHandshake = downstreamHandshake(pipeSide);
    await readExact(viewer, 12);
    viewer.write("RFB 003.008\n");
    await readExact(viewer, 2);
    viewer.write(Buffer.from([1, 0]));
    assert.deepEqual(await viewerHandshake, { shared: false });
    await readExact(viewer, 4);
    pipeSide.write(up.serverInitBytes);
    await readExact(viewer, 4);
    assert.deepEqual(
      await readExact(viewer, up.serverInitBytes.length - 4),
      up.serverInitBytes.subarray(4),
    );
    assert.deepEqual(fake.clientInits, [true]);
    upstream.destroy();
  });
});
