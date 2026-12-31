import { strict as assert } from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import {
  type AddressInfo,
  createServer as createNetServer,
  type Server as NetServer,
} from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import type { Duplex } from "node:stream";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Connection, type ParsedKey, Server, utils } from "ssh2";
import { ConnectionClosedError } from "./index";
import {
  connectSsh,
  openSshSession,
  SshHostKeyMismatchError,
  type SshTarget,
} from "./ssh";
import { ReplayDaemon } from "./testing/fixture-replay";

const USERNAME = "libvirt";

// A fake remote tool that relays its stdio to a Unix socket: either a fixed
// one (virt-ssh-helper) or the one after `-U` (nc, which exits otherwise).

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

  describe("with a server that holds several host keys", () => {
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

  describe("openSshSession", () => {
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
