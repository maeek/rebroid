import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createServer, type Server, type TLSSocket } from "node:tls";
import { ConnectionClosedError, connectTls } from "./index";
import {
  createTestAuthority,
  type TestCertificate,
} from "./testing/certificates";
import { ReplayDaemon } from "./testing/fixture-replay";

describe("connectTls", () => {
  const authority = createTestAuthority();
  const serverCertificate = authority.issue("libvirt-server");
  const clientCertificate: TestCertificate = authority.issue("libvirt-client");
  let server: Server;
  let port: number;
  let onSecureConnection: (socket: TLSSocket) => void;

  before(async () => {
    server = createServer(
      {
        ...serverCertificate,
        ca: authority.cert,
        requestCert: true,
        rejectUnauthorized: true,
      },
      (socket) => onSecureConnection(socket),
    );
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    port = (server.address() as AddressInfo).port;
  });
  after(() => new Promise((resolve) => server.close(resolve)));

  it("runs the handshake once the daemon accepts the client certificate", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-none");
    let peerName: string | undefined;
    onSecureConnection = (socket) => {
      peerName = String(socket.getPeerCertificate().subject.CN);
      // libvirt's daemon sends one byte 1 after checking the certificate.
      socket.write(Buffer.from([1]));
      socket.pipe(daemon.duplex).pipe(socket);
    };

    const client = await connectTls(
      { host: "localhost", port, ca: authority.cert, ...clientCertificate },
      { uri: "test:///default" },
    );
    assert.equal(client.libVersion, 12_005_000);
    await client.close();
    await daemon.done();
    assert.equal(peerName, "libvirt-client");
  });

  it("rejects when the daemon closes instead of accepting the certificate", async () => {
    onSecureConnection = (socket) => socket.end();

    await assert.rejects(
      connectTls(
        { host: "localhost", port, ca: authority.cert, ...clientCertificate },
        { uri: "test:///default" },
      ),
      (error: unknown) => {
        assert.ok(error instanceof ConnectionClosedError);
        assert.equal(error.reason, "socket-closed");
        assert.match(error.message, /certificate/);
        return true;
      },
    );
  });

  it("rejects a port outside 1-65535 before connecting", async () => {
    for (const bad of [0, 65_536, 1.5, Number.NaN]) {
      await assert.rejects(
        connectTls(
          { host: "localhost", port: bad, ca: authority.cert },
          { uri: "test:///default" },
        ),
        RangeError,
      );
    }
  });

  it("rejects an empty host or one with whitespace before connecting", async () => {
    for (const bad of ["", " localhost", "local host", "localhost\n"]) {
      await assert.rejects(
        connectTls(
          { host: bad, port, ca: authority.cert },
          { uri: "test:///default" },
        ),
        RangeError,
      );
    }
  });

  it("rejects with the TLS error when the daemon's certificate is not trusted", async () => {
    onSecureConnection = (socket) => socket.end();
    const otherAuthority = createTestAuthority("Other CA");

    await assert.rejects(
      connectTls(
        {
          host: "localhost",
          port,
          ca: otherAuthority.cert,
          ...clientCertificate,
        },
        { uri: "test:///default" },
      ),
      (error: unknown) => {
        assert.ok(!(error instanceof ConnectionClosedError));
        assert.equal(
          (error as NodeJS.ErrnoException).code,
          "SELF_SIGNED_CERT_IN_CHAIN",
        );
        return true;
      },
    );
  });
});
