import { strict as assert } from "node:assert";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ConnectionClosedError, connectSsh } from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

// The stub `ssh` runs the remote command with `/bin/sh -c`, as sshd does,
// with a PATH that holds only the fake remote tools of the test.
const stubSsh = (
  logPath: string,
  remoteBin: string,
  refuse: boolean,
) => `#!${process.execPath}
const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
require("node:fs").writeFileSync(${JSON.stringify(logPath)}, JSON.stringify(args));
if (${refuse}) {
  process.stderr.write("ssh: connect to host kvm.example port 2222: Connection refused\\n");
  process.exit(255);
}
const command = args.slice(args.indexOf("--") + 2).join(" ");
const child = spawn("/bin/sh", ["-c", command], {
  stdio: "inherit",
  env: { ...process.env, PATH: ${JSON.stringify(remoteBin)} + ":/usr/bin:/bin" },
});
child.on("exit", (code) => process.exit(code ?? 255));
`;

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

describe("connectSsh", () => {
  let directory: string;
  let remoteBin: string;
  let socketPath: string;
  let server: Server;
  let daemon: ReplayDaemon;

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), "libvirt-ssh-"));
    remoteBin = join(directory, "remote-bin");
    mkdirSync(remoteBin);
    socketPath = join(directory, "libvirt-sock");
    daemon = ReplayDaemon.fromFixture("handshake-none");
    server = createServer((socket) => {
      socket.pipe(daemon.duplex).pipe(socket);
    });
    await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  });
  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  });

  const installSsh = (refuse = false): string => {
    const path = join(directory, "ssh");
    writeExecutable(
      path,
      stubSsh(join(directory, "ssh.json"), remoteBin, refuse),
    );
    return path;
  };

  it("runs virt-ssh-helper with the URI on the remote host", async () => {
    const command = installSsh();
    writeExecutable(
      join(remoteBin, "virt-ssh-helper"),
      stubRelay(join(directory, "helper.json"), socketPath),
    );

    const client = await connectSsh(
      { host: "kvm.example", port: 2222, user: "libvirt", command },
      { uri: "test:///default" },
    );
    assert.equal(client.libVersion, 12_005_000);
    await client.close();
    await daemon.done();

    const sshArgs = readLog(join(directory, "ssh.json"));
    const host = sshArgs.indexOf("--") + 1;
    assert.equal(sshArgs[host], "kvm.example");
    assert.deepEqual(
      sshArgs.slice(sshArgs.indexOf("-p"), sshArgs.indexOf("-p") + 2),
      ["-p", "2222"],
    );
    assert.deepEqual(
      sshArgs.slice(sshArgs.indexOf("-l"), sshArgs.indexOf("-l") + 2),
      ["-l", "libvirt"],
    );
    assert.ok(sshArgs.includes("BatchMode=yes"));
    assert.deepEqual(readLog(join(directory, "helper.json")), [
      "test:///default",
    ]);
  });

  it("falls back to nc on the daemon socket when virt-ssh-helper is missing", async () => {
    const command = installSsh();
    writeExecutable(
      join(remoteBin, "nc"),
      stubRelay(join(directory, "nc.json"), null),
    );

    const client = await connectSsh(
      { host: "kvm.example", command, socketPath },
      { uri: "test:///default" },
    );
    await client.close();
    await daemon.done();

    assert.deepEqual(readLog(join(directory, "nc.json")), ["-U", socketPath]);
  });

  it("rejects with ConnectionClosedError when ssh cannot be started", async () => {
    const command = join(directory, "missing-ssh");

    await assert.rejects(
      connectSsh({ host: "kvm.example", command }, { uri: "test:///default" }),
      (error: unknown) => {
        assert.ok(error instanceof ConnectionClosedError);
        assert.equal(error.reason, "socket-closed");
        assert.equal((error.cause as NodeJS.ErrnoException).code, "ENOENT");
        return true;
      },
    );
  });

  it("rejects with ConnectionClosedError carrying ssh's exit status and message", async () => {
    const command = installSsh(true);

    await assert.rejects(
      connectSsh({ host: "kvm.example", command }, { uri: "test:///default" }),
      (error: unknown) => {
        assert.ok(error instanceof ConnectionClosedError);
        assert.equal(error.reason, "socket-closed");
        assert.match(error.message, /exited with code 255/);
        assert.match(error.message, /Connection refused/);
        return true;
      },
    );
    assert.ok(existsSync(join(directory, "ssh.json")));
  });

  it("refuses a host that ssh would read as an option", async () => {
    await assert.rejects(
      connectSsh({ host: "-oProxyCommand=true" }, { uri: "test:///default" }),
      RangeError,
    );
  });
});
