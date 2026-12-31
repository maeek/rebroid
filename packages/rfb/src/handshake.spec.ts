import { describe, it } from "vitest";
import assert from "node:assert/strict";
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
import { readExact } from "./reader";
import { createDuplexPair, createFakeRfbServer } from "./testing";

const versions = ["3.3", "3.7", "3.8"] as const;

describe("upstreamHandshake", () => {
  for (const version of versions) {
    describe(`RFB ${version}`, () => {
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
});

describe("upstreamSecurityHandshake and upstreamInitHandshake", () => {
  for (const version of versions) {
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
