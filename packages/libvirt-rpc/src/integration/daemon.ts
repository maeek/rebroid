// Starts a throwaway container from the integration image (built by
// scripts/integration.mts) and connects to its libvirtd over TCP or TLS on
// the host's loopback. Each suite file starts its own container and removes it
// in `after`.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { promisify } from "node:util";
import { connect, type ConnectOptions, type LibvirtClient } from "../client";
import { connectTls, type TlsTarget } from "../tls";
import {
  createTestAuthority,
  type TestAuthority,
  type TestCertificate,
} from "../testing/certificates";

const run = promisify(execFile);

export interface TestDaemon {
  /** The libvirt release in the image, such as `12.10.0`. */
  readonly version: string;
  /** The CA that signed the daemon's certificate. */
  readonly authority: TestAuthority;
  /** A client certificate the daemon accepts. */
  readonly clientCertificate: TestCertificate;
  /** Opens a client over the daemon's TCP listener (no authentication). */
  connect(options: ConnectOptions): Promise<LibvirtClient>;
  /** Opens a client over the daemon's TLS listener. */
  connectTls(
    tls: Omit<TlsTarget, "host" | "port">,
    options: ConnectOptions,
  ): Promise<LibvirtClient>;
  /** Runs `virsh` inside the container against the daemon. */
  virsh(uri: string, ...args: string[]): Promise<string>;
  /** Runs a shell command inside the container. */
  shell(script: string): Promise<string>;
  /** Removes the container. */
  stop(): Promise<void>;
}

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set: run the suite with \`pnpm --filter @rebroid/libvirt-rpc test:integration\``,
    );
  }
  return value;
};

export async function startDaemon(): Promise<TestDaemon> {
  const engine = required("LIBVIRT_RPC_CONTAINER_ENGINE");
  const image = required("LIBVIRT_RPC_DAEMON_IMAGE");
  const version = required("LIBVIRT_RPC_DAEMON_VERSION");
  const name = `rebroid-libvirt-rpc-test-${randomBytes(4).toString("hex")}`;
  const authority = createTestAuthority("libvirt-rpc test CA");
  const server = authority.issue("libvirt-rpc test daemon");
  const clientCertificate = authority.issue("libvirt-rpc test client");

  const exec = async (args: string[], input?: string): Promise<string> => {
    if (input === undefined) {
      const { stdout } = await run(engine, args);
      return stdout;
    }
    return new Promise((resolve, reject) => {
      const child = spawn(engine, args, { stdio: ["pipe", "pipe", "pipe"] });
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => (output += chunk));
      child.stderr.on("data", (chunk: Buffer) => (output += chunk));
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0
          ? resolve(output)
          : reject(new Error(`${engine} ${args[0]} exited ${code}: ${output}`)),
      );
      child.stdin.end(input);
    });
  };
  const shell = (script: string, input?: string) =>
    exec(["exec", "-i", name, "sh", "-c", script], input);
  const stop = async () => {
    await run(engine, ["rm", "--force", "--time", "0", name]).catch(() => {});
  };

  await exec([
    "run",
    "--detach",
    "--name",
    name,
    "--publish",
    "127.0.0.1::16509",
    "--publish",
    "127.0.0.1::16514",
    image,
  ]);
  try {
    const files: Record<string, string> = {
      "ca.pem": authority.cert,
      "server-cert.pem": server.cert,
      "server-key.pem": server.key,
    };
    for (const [file, content] of Object.entries(files)) {
      await shell(
        `mkdir -p /etc/pki/rpc-test && cat > /etc/pki/rpc-test/${file}`,
        content,
      );
    }
    await shell("touch /etc/pki/rpc-test/ready");
    const tcpPort = await publishedPort(exec, name, 16509);
    const tlsPort = await publishedPort(exec, name, 16514);

    const daemon: TestDaemon = {
      version,
      authority,
      clientCertificate,
      connect: (options) => connectTcp(tcpPort, options),
      connectTls: (tls, options) =>
        connectTls({ host: "127.0.0.1", port: tlsPort, ...tls }, options),
      virsh: (uri, ...args) =>
        exec(["exec", name, "virsh", "--quiet", "-c", uri, ...args]),
      shell: (script) => shell(script),
      stop,
    };
    await waitForDaemon(tcpPort, () =>
      exec(["logs", name]).catch((error: unknown) => String(error)),
    );
    return daemon;
  } catch (error) {
    // A container that exited has no published port: say why.
    const logs = await exec(["logs", name]).catch(() => "");
    await stop();
    throw logs ? new Error(`${String(error)}\ncontainer log:\n${logs}`) : error;
  }
}

async function publishedPort(
  exec: (args: string[]) => Promise<string>,
  name: string,
  port: number,
): Promise<number> {
  const output = await exec(["port", name, `${port}/tcp`]);
  const match = /:(\d+)\s*$/m.exec(output.trim());
  if (!match) throw new Error(`no published port for ${port}: ${output}`);
  return Number(match[1]);
}

async function connectTcp(
  port: number,
  options: ConnectOptions,
  handshakeTimeout = 10_000,
): Promise<LibvirtClient> {
  const socket = createConnection({ host: "127.0.0.1", port });
  const timer = setTimeout(
    () => socket.destroy(new Error("handshake timed out")),
    handshakeTimeout,
  );
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", () => {
        socket.off("error", reject);
        resolve();
      });
      socket.once("error", reject);
    });
    return await connect(socket, options);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The engine's port forwarder accepts connections before libvirtd listens,
 * so retry a whole handshake until one succeeds.
 */
async function waitForDaemon(
  port: number,
  logs: () => Promise<string>,
): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const client = await connectTcp(
        port,
        { uri: "test:///default", keepalive: false },
        2_000,
      );
      await client.close();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(`libvirtd did not start:\n${await logs()}`, {
    cause: lastError,
  });
}
