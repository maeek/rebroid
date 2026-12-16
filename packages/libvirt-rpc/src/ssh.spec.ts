import { strict as assert } from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  type AddressInfo,
  createServer as createNetServer,
  type Server as NetServer,
  type Socket,
} from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Connection, type ParsedKey, Server, utils } from "ssh2";
import {
  ConnectionClosedError,
  connectSsh,
  SshAuthenticationError,
  SshHostKeyMismatchError,
  type SshTarget,
} from "./index";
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

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), "libvirt-ssh-"));
    remoteBin = join(directory, "remote-bin");
    mkdirSync(remoteBin);
    socketPath = join(directory, "libvirt-sock");
    children = [];
    sshConnections = [];
    authenticationAttempts = 0;
    daemon = ReplayDaemon.fromFixture("handshake-none");
    unixServer = createNetServer((socket) => {
      socket.pipe(daemon.duplex).pipe(socket);
    });
    await new Promise<void>((resolve) =>
      unixServer.listen(socketPath, resolve),
    );

    // An sshd that accepts only the test's client key and runs each exec
    // request with `/bin/sh -c`, as sshd does, on a PATH that holds only the
    // fake remote tools of the test.
    const allowed = parsed(clientKeys.public);
    sshServer = new Server({ hostKeys: [hostKeys.private] }, (connection) => {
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
        connection.on("session", (acceptSession) => {
          acceptSession().on("exec", (acceptExec, _reject, info) => {
            const channel = acceptExec();
            const child = spawn("/bin/sh", ["-c", info.command], {
              env: { PATH: `${remoteBin}:/usr/bin:/bin` },
            });
            children.push(child);
            // sshd reports the exit status before closing the channel.
            child.stdout.pipe(channel, { end: false });
            child.stderr.pipe(channel.stderr, { end: false });
            channel.pipe(child.stdin);
            child.stdin.on("error", () => undefined);
            child.on("close", (code) => {
              channel.exit(code ?? 255);
              channel.end();
            });
          });
        });
      });
    });
    await new Promise<void>((resolve) =>
      sshServer.listen(0, "127.0.0.1", resolve),
    );
    port = (sshServer.address() as AddressInfo).port;
  });
  afterEach(async () => {
    for (const child of children) child.kill();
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

  it("refuses a different host key before authenticating", async () => {
    const otherHost = utils.generateKeyPairSync("ed25519");

    await assert.rejects(
      connectSsh(target({ hostKey: fingerprintOf(otherHost.public) }), {
        uri: "test:///default",
      }),
      (error: unknown) => {
        assert.ok(error instanceof SshHostKeyMismatchError);
        assert.equal(error.fingerprint, fingerprintOf(hostKeys.public));
        return true;
      },
    );
    assert.equal(authenticationAttempts, 0);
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

  describe("against a server that never answers", () => {
    let silent: NetServer;
    let silentPort: number;
    const sockets: Socket[] = [];

    beforeEach(async () => {
      silent = createNetServer((socket) => sockets.push(socket));
      await new Promise<void>((resolve) =>
        silent.listen(0, "127.0.0.1", resolve),
      );
      silentPort = (silent.address() as AddressInfo).port;
    });
    afterEach(async () => {
      for (const socket of sockets.splice(0)) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
    });

    it("rejects with ConnectionClosedError when the timeout passes", async () => {
      await assert.rejects(
        connectSsh(target({ port: silentPort }), {
          uri: "test:///default",
          timeout: 100,
        }),
        (error: unknown) => {
          assert.ok(error instanceof ConnectionClosedError);
          assert.equal((error.cause as Error).name, "TimeoutError");
          return true;
        },
      );
    });

    it("rejects with the signal's reason when aborted", async () => {
      const controller = new AbortController();
      const reason = new Error("stop");
      const connecting = connectSsh(target({ port: silentPort }), {
        uri: "test:///default",
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(reason), 50);

      await assert.rejects(connecting, (error: unknown) => error === reason);
    });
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

  it("refuses an invalid host or host key before connecting", async () => {
    await assert.rejects(
      connectSsh(target({ host: "-oProxyCommand=x y" }), {
        uri: "test:///default",
      }),
      RangeError,
    );
    await assert.rejects(
      connectSsh(target({ hostKey: "not a key" }), { uri: "test:///default" }),
      RangeError,
    );
    assert.equal(sshConnections.length, 0);
  });
});
