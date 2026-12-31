import { strict as assert } from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import {
  type AddressInfo,
  createConnection,
  createServer as createNetServer,
  type Server as NetServer,
  Socket,
} from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import type { Duplex } from "node:stream";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { Client, type Connection, type ParsedKey, Server, utils } from "ssh2";
import { ConnectionClosedError } from "./index";
import {
  connectSsh,
  openSshSession,
  SshAuthenticationError,
  SshChannelRefusedError,
  SshHostKeyMismatchError,
  type SshTarget,
} from "./ssh";
import { ReplayDaemon } from "./testing/fixture-replay";

const USERNAME = "libvirt";

// A fake remote tool that relays its stdio to a Unix socket: either a fixed
// one (virt-ssh-helper) or the one after `-U` (nc, which exits otherwise).
const stubRelay = (
  logPath: string,
  fixedSocket: string | null,
) => `#!${process.execPath}
const args = process.argv.slice(2);
const socketPath = ${JSON.stringify(fixedSocket)} ?? args[args.indexOf("-U") + 1];
if (!socketPath || (${fixedSocket === null} && !args.includes("-U"))) process.exit(1);
require("node:fs").writeFileSync(${JSON.stringify(logPath)}, JSON.stringify(args));
const socket = require("node:net").createConnection(socketPath);
process.stdin.pipe(socket);
socket.pipe(process.stdout);
socket.on("close", () => process.exit(0));
`;

const writeExecutable = (path: string, content: string) => {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
};

/** The host's copy of a tool the remote script itself runs (`sh`, `grep`). */
const hostTool = (name: string): string => {
  const path = ["/bin", "/usr/bin"]
    .map((directory) => join(directory, name))
    .find((candidate) => existsSync(candidate));
  if (!path) throw new Error(`${name} not found in /bin or /usr/bin`);
  return path;
};

/**
 * Ends a detached child and what it started. A grandchild left running holds
 * the child's pipes, which keep this process alive.
 */
const endGroup = ({ pid, exitCode, signalCode }: ChildProcess): void => {
  if (pid === undefined || exitCode !== null || signalCode !== null) return;
  process.kill(-pid, "SIGTERM");
};

const readLog = (path: string): string[] =>
  JSON.parse(readFileSync(path, "utf8")) as string[];

/** OpenSSH's `SHA256:` fingerprint of an OpenSSH public key line. */
const fingerprintOf = (publicKey: string): string =>
  `SHA256:${createHash("sha256")
    .update(Buffer.from(publicKey.split(" ")[1] ?? "", "base64"))
    .digest("base64")
    .replace(/=+$/, "")}`;

const parsed = (key: string): ParsedKey => {
  const result = utils.parseKey(key);
  if (result instanceof Error) throw result;
  return result;
};

const hostKeys = utils.generateKeyPairSync("ed25519");
const ecdsaHostKeys = utils.generateKeyPairSync("ecdsa", { bits: 256 });
const rsaHostKeys = utils.generateKeyPairSync("rsa", { bits: 2048 });
const clientKeys = utils.generateKeyPairSync("ed25519");

describe("connectSsh", () => {
  let directory: string;
  let remoteBin: string;
  let socketPath: string;
  let unixServer: NetServer;
  let sshServer: Server;
  let port: number;
  let daemon: ReplayDaemon;
  let children: ChildProcess[];
  let sshConnections: Connection[];
  let authenticationAttempts: number;
  let onExec: (() => void) | undefined;
  let onStreamLocal:
    | ((
        accept: () => Duplex,
        reject: () => void,
        info: { socketPath: string },
      ) => void)
    | undefined;
  let onTcp:
    | ((
        accept: () => Duplex,
        reject: () => void,
        info: { destIP: string; destPort: number },
      ) => void)
    | undefined;

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), "libvirt-ssh-"));
    remoteBin = join(directory, "remote-bin");
    mkdirSync(remoteBin);
    for (const tool of ["sh", "grep"]) {
      symlinkSync(hostTool(tool), join(remoteBin, tool));
    }
    socketPath = join(directory, "libvirt-sock");
    children = [];
    sshConnections = [];
    authenticationAttempts = 0;
    onExec = undefined;
    onStreamLocal = undefined;
    onTcp = undefined;
    daemon = ReplayDaemon.fromFixture("handshake-none");
    unixServer = createNetServer((socket) => {
      socket.pipe(daemon.duplex).pipe(socket);
    });
    await new Promise<void>((resolve) =>
      unixServer.listen(socketPath, resolve),
    );

    // An sshd that accepts only the test's client key and runs each exec
    // request with `/bin/sh -c`, as sshd does, on a PATH that holds only the
    // fake remote tools of the test, plus the `sh` and `grep` the remote
    // script runs. Nothing else from the host is on it: a host with libvirt
    // installed has a real virt-ssh-helper and nc, which would hide the
    // fallback paths under test.
    const allowed = parsed(clientKeys.public);
    sshServer = new Server(
      {
        hostKeys: [
          hostKeys.private,
          ecdsaHostKeys.private,
          rsaHostKeys.private,
        ],
      },
      (connection) => {
        sshConnections.push(connection);
        connection.on("error", () => undefined);
        connection.on("authentication", (context) => {
          authenticationAttempts += 1;
          if (
            context.method !== "publickey" ||
            context.username !== USERNAME ||
            context.key.algo !== allowed.type ||
            !context.key.data.equals(allowed.getPublicSSH())
          ) {
            context.reject(["publickey"]);
            return;
          }
          if (
            context.signature === undefined ||
            (context.blob !== undefined &&
              allowed.verify(context.blob, context.signature, context.hashAlgo))
          ) {
            context.accept();
          } else {
            context.reject(["publickey"]);
          }
        });
        connection.on("ready", () => {
          connection.on("openssh.streamlocal", (accept, reject, info) => {
            if (onStreamLocal) onStreamLocal(accept, reject, info);
            else reject();
          });
          connection.on("tcpip", (accept, reject, info) => {
            if (onTcp) onTcp(accept, reject, info);
            else reject();
          });
          connection.on("session", (acceptSession) => {
            acceptSession().on("exec", (acceptExec, _reject, info) => {
              const channel = acceptExec();
              onExec?.();
              const child = spawn("/bin/sh", ["-c", info.command], {
                env: { PATH: remoteBin },
                // A group of its own, so that the cleanup ends what it started.
                detached: true,
              });
              children.push(child);
              // sshd reports the exit status before closing the channel.
              child.stdout.pipe(channel, { end: false });
              child.stderr.pipe(channel.stderr, { end: false });
              channel.pipe(child.stdin);
              child.stdin.on("error", () => undefined);
              child.on("close", (code) => {
                // The client may be gone by now, and ssh2 throws on a
                // compressed write to a connection it has cleaned up.
                try {
                  channel.exit(code ?? 255);
                  channel.end();
                } catch {
                  // Nobody is left to tell.
                }
              });
            });
          });
        });
      },
    );
    await new Promise<void>((resolve) =>
      sshServer.listen(0, "127.0.0.1", resolve),
    );
    port = (sshServer.address() as AddressInfo).port;
  });
  afterEach(async () => {
    for (const child of children) endGroup(child);
    for (const connection of sshConnections) connection.end();
    await new Promise((resolve) => sshServer.close(resolve));
    await new Promise((resolve) => unixServer.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  });

  const target = (overrides: Partial<SshTarget> = {}): SshTarget => ({
    host: "127.0.0.1",
    port,
    username: USERNAME,
    privateKey: clientKeys.private,
    hostKey: fingerprintOf(hostKeys.public),
    ...overrides,
  });

  it("runs virt-ssh-helper with the URI on the remote host", async () => {
    writeExecutable(
      join(remoteBin, "virt-ssh-helper"),
      stubRelay(join(directory, "helper.json"), socketPath),
    );

    const client = await connectSsh(target(), { uri: "test:///default" });
    assert.equal(client.libVersion, 12_005_000);
    await client.close();
    await daemon.done();

    assert.deepEqual(readLog(join(directory, "helper.json")), [
      "test:///default",
    ]);
  });

  it("falls back to nc on the daemon socket and accepts a pinned public key", async () => {
    writeExecutable(
      join(remoteBin, "nc"),
      stubRelay(join(directory, "nc.json"), null),
    );

    const client = await connectSsh(
      target({ hostKey: hostKeys.public, socketPath }),
      { uri: "test:///default" },
    );
    await client.close();
    await daemon.done();

    assert.deepEqual(readLog(join(directory, "nc.json")), ["-U", socketPath]);
  });

  describe("with a server that holds several host keys", () => {
    it("makes no more connections once it knows the type of a pinned key", async () => {
      const rsaServer = utils.generateKeyPairSync("rsa", { bits: 2048 });
      let connections = 0;
      const server = new Server(
        { hostKeys: [hostKeys.private, rsaServer.private] },
        (connection) => {
          connections += 1;
          connection.on("error", () => undefined);
          connection.on("authentication", (context) => context.accept());
        },
      );
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const pinned = target({
        port: (server.address() as AddressInfo).port,
        hostKey: fingerprintOf(rsaServer.public),
      });

      await (await openSshSession(pinned)).close();
      assert.equal(connections, 2);
      await (await openSshSession(pinned)).close();
      assert.equal(connections, 3);
      await new Promise((resolve) => server.close(resolve));
    });

    it("reports the preferred key's fingerprint when no key matches", async () => {
      const other = utils.generateKeyPairSync("ed25519");
      for (const hostKey of [other.public, fingerprintOf(other.public)]) {
        await assert.rejects(
          connectSsh(target({ hostKey }), { uri: "test:///default" }),
          (error: unknown) => {
            assert.ok(error instanceof SshHostKeyMismatchError);
            assert.equal(error.fingerprint, fingerprintOf(hostKeys.public));
            return true;
          },
        );
      }
      assert.equal(authenticationAttempts, 0);
    });
  });

  it("passes -r and the read-only socket when connecting read-only", async () => {
    writeExecutable(
      join(remoteBin, "virt-ssh-helper"),
      stubRelay(join(directory, "helper.json"), socketPath),
    );
    daemon = ReplayDaemon.fromFixture("handshake-polkit");
    const client = await connectSsh(target(), {
      uri: "qemu:///system",
      readOnly: true,
      keepalive: false,
    });
    await client.close();
    await daemon.done();
    assert.deepEqual(readLog(join(directory, "helper.json")), [
      "-r",
      "qemu:///system",
    ]);
  });

  it("rejects with SshAuthenticationError when the server refuses the key", async () => {
    const otherClient = utils.generateKeyPairSync("ed25519", {
      passphrase: "secret-passphrase",
      cipher: "aes256-ctr",
      rounds: 4,
    });

    await assert.rejects(
      connectSsh(
        target({
          privateKey: otherClient.private,
          passphrase: "secret-passphrase",
        }),
        { uri: "test:///default" },
      ),
      (error: unknown) => {
        assert.ok(error instanceof SshAuthenticationError);
        assert.doesNotMatch(String(error.message), /secret-passphrase/);
        assert.doesNotMatch(String(error.message), /PRIVATE KEY|BEGIN/);
        return true;
      },
    );
  });

  it("rejects with ConnectionClosedError carrying the remote command's exit", async () => {
    writeExecutable(
      join(remoteBin, "nc"),
      `#!/bin/sh\necho "nc: unix connect failed: No such file or directory" >&2\nexit 1\n`,
    );

    await assert.rejects(
      connectSsh(target(), { uri: "test:///default" }),
      (error: unknown) => {
        assert.ok(error instanceof ConnectionClosedError);
        assert.equal(error.reason, "socket-closed");
        assert.match(error.message, /exited with code 1/);
        assert.match(error.message, /unix connect failed/);
        return true;
      },
    );
  });

  it("closes the SSH connection when the client closes", async () => {
    writeExecutable(
      join(remoteBin, "virt-ssh-helper"),
      stubRelay(join(directory, "helper.json"), socketPath),
    );
    const client = await connectSsh(target(), { uri: "test:///default" });
    const [connection] = sshConnections;
    assert.ok(connection);
    const serverSawClose = new Promise<void>((resolve) =>
      connection.once("close", () => resolve()),
    );

    await client.close();
    await serverSawClose;
    const closed = await client.closed;
    assert.equal(closed.reason, "local-close");
  });

  it("survives a server that breaks the error output of a channel", async () => {
    let broken = false;
    onTcp = (accept) => {
      accept();
      const { _protocol: protocol } = sshConnections[0] as unknown as {
        _protocol: {
          channelEOF: (id: number) => void;
          channelExtData: (id: number, data: Buffer, type: number) => void;
        };
      };
      protocol.channelEOF(0);
      protocol.channelExtData(0, Buffer.from("x"), 1);
      protocol.channelExtData(0, Buffer.from("y"), 1);
      broken = true;
    };
    const session = await openSshSession(target());

    const channel = await session.openTcp("127.0.0.1", 9);
    channel.on("error", () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(broken, true);
    await session.close();
  });

  it("ends the client with ConnectionClosedError when the SSH connection is lost", async () => {
    const lossDaemon = ReplayDaemon.fromText(
      readFileSync(
        join(__dirname, "..", "fixtures", "handshake-none.fixture"),
        "utf8",
      )
        .split("\n")
        .filter((line) => !/CONNECT_CLOSE/.test(line))
        .join("\n"),
    );
    daemon = lossDaemon;
    writeExecutable(
      join(remoteBin, "virt-ssh-helper"),
      stubRelay(join(directory, "helper.json"), socketPath),
    );
    const client = await connectSsh(target(), { uri: "test:///default" });

    for (const connection of sshConnections) connection.end();
    const closed = await client.closed;
    assert.ok(closed instanceof ConnectionClosedError);
    assert.equal(closed.reason, "socket-closed");
  });

  describe("the vendor check", () => {
    const strictVendorOf = async (open: () => Promise<unknown>) => {
      const seen: unknown[] = [];
      const connect = Client.prototype.connect;
      const spy = mock.method(
        Client.prototype,
        "connect",
        function (this: Client, config: { strictVendor?: boolean }) {
          seen.push(config.strictVendor);
          return connect.call(this, config as never);
        },
      );
      try {
        const opened = await open();
        if (opened && typeof opened === "object" && "close" in opened) {
          await (opened as { close(): Promise<void> }).close();
        }
      } finally {
        spy.mock.restore();
      }
      return seen;
    };

    it("is turned off for a session only", async () => {
      assert.deepEqual(await strictVendorOf(() => openSshSession(target())), [
        false,
      ]);
    });
  });

  describe("openSshSession", () => {
    const relayTo = (accept: () => Duplex, path: string) => {
      const channel = accept();
      const upstream = createConnection(path);
      channel.pipe(upstream).pipe(channel);
      upstream.on("error", () => channel.destroy());
      channel.on("close", () => upstream.destroy());
    };

    it("opens a channel to a Unix socket and relays both ways", async () => {
      const seen: string[] = [];
      onStreamLocal = (accept, _reject, info) => {
        seen.push(info.socketPath);
        const channel = accept();
        channel.write("hello from the host");
        channel.on("data", (chunk: Buffer) => channel.write(chunk));
      };
      const session = await openSshSession(target());
      const stream = await session.openStreamLocal("/run/vm.sock");
      const received = once(stream, "data");
      stream.write("ping");
      let text = "";
      for (const chunk of (await received) as Buffer[]) text += chunk;
      stream.destroy();
      await session.close();

      assert.deepEqual(seen, ["/run/vm.sock"]);
      assert.match(text, /hello from the host/);
    });

    it("delivers writes made as soon as the channel is open, in order", async () => {
      const clientSocket = join(directory, "echo-sock");
      const received: Buffer[] = [];
      const echo = createNetServer((socket) => {
        socket.on("data", (chunk: Buffer) => {
          received.push(chunk);
          socket.write(chunk);
        });
      });
      await new Promise<void>((resolve) => echo.listen(clientSocket, resolve));
      onStreamLocal = (accept) => relayTo(accept, clientSocket);
      const session = await openSshSession(target());
      try {
        const stream = await session.openStreamLocal(clientSocket);
        const parts = Array.from({ length: 50 }, (_, i) => `frame-${i};`);
        for (const part of parts) stream.write(part);
        let echoed = "";
        for await (const chunk of stream) {
          echoed += chunk;
          if (echoed.length >= parts.join("").length) break;
        }
        assert.equal(echoed, parts.join(""));
        assert.equal(Buffer.concat(received).toString(), parts.join(""));
      } finally {
        await session.close();
        await new Promise((resolve) => echo.close(resolve));
      }
    });

    it("rejects a refusal with the reason code and not the server's text", async () => {
      onStreamLocal = (_accept, reject) => reject();
      const session = await openSshSession(target());
      try {
        await assert.rejects(
          session.openStreamLocal("/run/vm.sock"),
          (error: unknown) => {
            assert.ok(error instanceof SshChannelRefusedError);
            // ssh2's server answers a rejected channel with CONNECT_FAILED.
            assert.equal(error.reason, 2);
            assert.match(error.message, /reason code 2/);
            return true;
          },
        );
        // The session survives a refusal.
        onStreamLocal = (accept) => {
          accept();
        };
        const stream = await session.openStreamLocal("/run/vm.sock");
        stream.destroy();
      } finally {
        await session.close();
      }
    });

    it("opens a channel to a TCP port as the server sees it, next to one to a socket", async () => {
      const seen: object[] = [];
      onStreamLocal = (accept) => {
        accept();
      };
      onTcp = (accept, _reject, { destIP, destPort }) => {
        seen.push({ destIP, destPort });
        const channel = accept();
        channel.pipe(channel);
      };
      const session = await openSshSession(target());
      try {
        const socket = await session.openStreamLocal("/run/vm.sock");
        const stream = await session.openTcp("192.168.122.17", 3389);
        stream.write("ping");
        const [chunk] = (await once(stream, "data")) as [Buffer];
        assert.equal(chunk.toString(), "ping");
        assert.deepEqual(seen, [{ destIP: "192.168.122.17", destPort: 3389 }]);
        stream.destroy();
        assert.equal(socket.destroyed, false);
      } finally {
        await session.close();
      }
    });

    it("rejects with the signal's reason when aborted before the channel opens", async () => {
      let pendingAccept: (() => Duplex) | undefined;
      onStreamLocal = (accept) => {
        pendingAccept = accept;
      };
      const session = await openSshSession(target());
      try {
        const controller = new AbortController();
        const reason = new Error("stop");
        const opening = session.openStreamLocal(
          "/run/vm.sock",
          controller.signal,
        );
        setTimeout(() => controller.abort(reason), 50);
        await assert.rejects(opening, (error: unknown) => error === reason);

        // The server confirms later; the channel is closed, not leaked.
        const channel = pendingAccept?.();
        assert.ok(channel);
        channel.resume();
        await once(channel, "end");
      } finally {
        await session.close();
      }
    });

    it("closes an open channel when the signal aborts", async () => {
      let serverChannel: Duplex | undefined;
      onStreamLocal = (accept) => {
        serverChannel = accept();
      };
      const session = await openSshSession(target());
      try {
        const controller = new AbortController();
        const stream = await session.openStreamLocal(
          "/run/vm.sock",
          controller.signal,
        );
        const closed = once(stream, "close");
        controller.abort();
        await closed;
        assert.ok(stream.destroyed);
        assert.ok(serverChannel);
        serverChannel.resume();
        await once(serverChannel, "end");
      } finally {
        await session.close();
      }
    });

    it("closes every channel and the connection on close()", async () => {
      onStreamLocal = (accept) => {
        accept();
      };
      const session = await openSshSession(target());
      const first = await session.openStreamLocal("/run/a.sock");
      const second = await session.openStreamLocal("/run/b.sock");
      const [connection] = sshConnections;
      assert.ok(connection);
      const serverSawClose = once(connection, "close");

      await session.close();
      await session.closed;
      await serverSawClose;
      assert.ok(first.destroyed);
      assert.ok(second.destroyed);
      await assert.rejects(
        session.openStreamLocal("/run/a.sock"),
        (error: unknown) =>
          error instanceof ConnectionClosedError &&
          error.reason === "local-close",
      );
      await session.close();
    });

    it("settles closed and ends the channels when the connection is lost", async () => {
      onStreamLocal = (accept) => {
        accept();
      };
      const session = await openSshSession(target());
      const stream = await session.openStreamLocal("/run/vm.sock");
      const streamClosed = once(stream, "close");

      for (const connection of sshConnections) connection.end();
      await session.closed;
      await streamClosed;
      await assert.rejects(
        session.openStreamLocal("/run/vm.sock"),
        (error: unknown) =>
          error instanceof ConnectionClosedError &&
          error.reason === "socket-closed",
      );
    });

    it("rejects a pending open with ConnectionClosedError when the connection is lost", async () => {
      onStreamLocal = () => undefined;
      const session = await openSshSession(target());
      const opening = session.openStreamLocal("/run/vm.sock");
      setTimeout(() => {
        for (const connection of sshConnections) connection.end();
      }, 50);
      await assert.rejects(
        opening,
        (error: unknown) =>
          error instanceof ConnectionClosedError &&
          error.reason === "socket-closed",
      );
      await session.closed;
    });

    it("accepts a pinned key of any type the server holds", async () => {
      for (const key of [
        ecdsaHostKeys.public,
        fingerprintOf(rsaHostKeys.public),
      ]) {
        const session = await openSshSession(target({ hostKey: key }));
        await session.close();
      }
    });

    it("rejects with ConnectionClosedError when the timeout passes", async () => {
      const held: Socket[] = [];
      const silent = createNetServer((socket) => held.push(socket));
      await new Promise<void>((resolve) =>
        silent.listen(0, "127.0.0.1", resolve),
      );
      try {
        await assert.rejects(
          openSshSession(
            target({ port: (silent.address() as AddressInfo).port }),
            { timeout: 100 },
          ),
          (error: unknown) => {
            assert.ok(error instanceof ConnectionClosedError);
            assert.equal((error.cause as Error).name, "TimeoutError");
            return true;
          },
        );
      } finally {
        for (const socket of held) socket.destroy();
        await new Promise((resolve) => silent.close(resolve));
      }
    });

    it("rejects with the signal's reason when the connection is aborted", async () => {
      const held: Socket[] = [];
      const silent = createNetServer((socket) => held.push(socket));
      await new Promise<void>((resolve) =>
        silent.listen(0, "127.0.0.1", resolve),
      );
      try {
        const controller = new AbortController();
        const reason = new Error("stop");
        const opening = openSshSession(
          target({ port: (silent.address() as AddressInfo).port }),
          { signal: controller.signal },
        );
        setTimeout(() => controller.abort(reason), 50);
        await assert.rejects(opening, (error: unknown) => error === reason);
      } finally {
        for (const socket of held) socket.destroy();
        await new Promise((resolve) => silent.close(resolve));
      }
    });

    it("asks ssh2 for keepalive probes", async () => {
      const connectSpy = mock.method(Client.prototype, "connect");
      try {
        const session = await openSshSession(target());
        await session.close();
        const config = connectSpy.mock.calls[0]?.arguments[0];
        assert.ok((config?.keepaliveInterval ?? 0) > 0);
        assert.ok((config?.keepaliveCountMax ?? 0) > 0);
      } finally {
        connectSpy.mock.restore();
      }
    });

    it("refuses an invalid host or host key before connecting", async () => {
      await assert.rejects(
        openSshSession(target({ host: "-oProxyCommand=x y" })),
        RangeError,
      );
      await assert.rejects(
        openSshSession(target({ hostKey: "not a key" })),
        RangeError,
      );
      assert.equal(sshConnections.length, 0);
    });
  });
});
