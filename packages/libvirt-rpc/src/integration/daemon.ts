// Starts a throwaway container from the integration image (built by
// scripts/integration.mts) and connects to its libvirtd over TCP on the
// host's loopback. Each suite file starts its own container and removes it
// in `after`.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { promisify } from "node:util";
import { connect, type ConnectOptions, type LibvirtClient } from "../client";

const run = promisify(execFile);

export interface TestDaemon {
  /** The libvirt release in the image, such as `12.10.0`. */
  readonly version: string;
  /** Opens a client over the daemon's TCP listener (no authentication). */
  connect(options: ConnectOptions): Promise<LibvirtClient>;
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

  const exec = async (args: string[]): Promise<string> =>
    (await run(engine, args)).stdout;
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
    image,
  ]);
  try {
    const tcpPort = await publishedPort(exec, name, 16509);

    const daemon: TestDaemon = {
      version,
      connect: (options) => connectTcp(tcpPort, options),
      virsh: (uri, ...args) =>
        exec(["exec", name, "virsh", "--quiet", "-c", uri, ...args]),
      shell: (script) => exec(["exec", name, "sh", "-c", script]),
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
