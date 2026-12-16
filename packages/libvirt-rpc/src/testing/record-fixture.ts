// Records a fixture from a real libvirt daemon:
//
//   pnpm --filter @rebroid/libvirt-rpc record <socket> <scenario> [output] [--uri <uri>]
//
// <socket> is a Unix socket path or `tcp://<host>:<port>` for a daemon with
// `listen_tcp` and `auth_tcp = "none"`, such as the integration image. `--uri`
// replaces the scenario's URI, for example `storage:///system` for the stream
// scenarios against the integration image.
//
// The client runs a scripted scenario over a tap on the socket; every
// frame either side sends becomes a `tx`/`rx` line with a short description.
// The output defaults to fixtures/<scenario>.fixture. Event scenarios
// trigger changes with `virsh` (on PATH) over a second, unrecorded
// connection to the same daemon.
//
// Most scenarios open test:///default. The stream scenarios open
// qemu:///session and need a started directory pool named "rpc" holding a
// raw volume "disk.img" of at least 4 KiB. upload-daemon-error writes past
// the requested length, which the daemon fails with a stream error.
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createConnection, type Socket } from "node:net";
import { join } from "node:path";
import { Duplex, Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { connect, type LibvirtClient } from "../client";
import {
  DomainEventID,
  NetworkEventID,
  StoragePoolEventID,
} from "../generated/constants";
import { decodeFrame, FrameDecoder } from "../framing";
import {
  KEEPALIVE_PROGRAM,
  NetMessageType,
  remoteEvents,
  remoteProcedures,
} from "../generated/protocol";

interface Recording {
  lines: string[];
  mark(label: string): void;
}

interface Daemon {
  /** Runs `virsh` against the daemon's `test:///default` driver. */
  virsh(...args: string[]): Promise<void>;
}

type Run = (
  client: LibvirtClient,
  recording: Recording,
  daemon: Daemon,
) => Promise<void>;
type Scenario = Run | { uri: string; run: Run };

/** The pool and name select the volume; the daemon ignores the key. */
const vol = { pool: "rpc", name: "disk.img", key: "/pool/disk.img" };

const session = (run: Run): Scenario => ({ uri: "qemu:///session", run });

/** Reads `count` events, then leaves the loop (which unsubscribes). */
async function take(events: AsyncIterable<unknown>, count: number) {
  let seen = 0;
  for await (const _event of events) {
    seen += 1;
    if (seen === count) break;
  }
}

const scenarios: Record<string, Scenario> = {
  "handshake-none": async () => {},
  "list-and-get": async (client) => {
    await client.connectListAllDomains({ needResults: 1, flags: 0 });
    const { dom } = await client.domainLookupByName({ name: "test" });
    await client.domainGetXmlDesc({ dom, flags: 0 });
  },
  "daemon-error": async (client) => {
    await client.domainLookupByName({ name: "missing" }).catch(() => {});
  },
  "abort-late-reply": async (client, recording) => {
    const controller = new AbortController();
    const aborted = client.domainLookupByName(
      { name: "test" },
      { signal: controller.signal },
    );
    recording.mark("sent");
    controller.abort();
    await aborted.catch(() => {});
    // Give the late reply time to arrive before the next call.
    await new Promise((resolve) => setTimeout(resolve, 200));
    await client.connectGetType();
  },
  "upload-finish": session(async (client) => {
    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    await pipeline(Readable.from([Buffer.from("hello libvirt\n")]), stream);
  }),
  "upload-daemon-error": session(async (client) => {
    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 4n,
      flags: 0,
    });
    await pipeline(
      Readable.from([Buffer.from("more than four bytes")]),
      stream,
    ).catch(() => {});
    await client.connectGetType();
  }),
  "download-finish": session(async (client) => {
    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    await buffer(stream);
  }),
  "upload-abort": session(async (client) => {
    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    stream.write(Buffer.from("partial"));
    stream.destroy();
    await client.connectGetType();
  }),
  "domain-events-lifecycle": async (client, recording, daemon) => {
    const events = await client.domainEvents(DomainEventID.LIFECYCLE);
    recording.mark("registered");
    await daemon.virsh("suspend", "test");
    await daemon.virsh("resume", "test");
    await take(events, 2);
  },
  "domain-events-fan-out": async (client, recording, daemon) => {
    const first = await client.domainEvents(DomainEventID.LIFECYCLE);
    const second = await client.domainEvents(DomainEventID.LIFECYCLE);
    const { dom } = await client.domainLookupByName({ name: "test" });
    const filtered = await client.domainEvents(DomainEventID.LIFECYCLE, {
      dom,
    });
    recording.mark("registered");
    await daemon.virsh("suspend", "test");
    await Promise.all([first.next(), second.next(), filtered.next()]);
    await first.return();
    await filtered.return();
    await settle();
    recording.mark("first-left");
    await daemon.virsh("resume", "test");
    await second.next();
    await second.return();
  },
  "domain-events-abort": async (client, recording) => {
    const listening = new AbortController();
    const events = await client.domainEvents(DomainEventID.LIFECYCLE, {
      signal: listening.signal,
    });
    const waiting = events.next();
    listening.abort();
    await waiting.catch(() => {});
    const registering = new AbortController();
    const subscribing = client.domainEvents(DomainEventID.REBOOT, {
      signal: registering.signal,
    });
    registering.abort();
    await subscribing.catch(() => {});
    await settle();
    recording.mark("aborted");
  },
  "domain-events-overflow": async (client, recording, daemon) => {
    const events = await client.domainEvents(DomainEventID.LIFECYCLE, {
      bufferSize: 1,
    });
    recording.mark("registered");
    await daemon.virsh("suspend", "test");
    await daemon.virsh("resume", "test");
    await settle();
    await events.next();
    await events.next().catch(() => {});
  },
  "network-and-pool-events": async (client, recording, daemon) => {
    const network = await client.networkEvents(NetworkEventID.LIFECYCLE);
    const refresh = await client.storagePoolEvents(StoragePoolEventID.REFRESH);
    recording.mark("registered");
    await daemon.virsh("net-destroy", "default");
    await daemon.virsh("pool-refresh", "default-pool");
    await daemon.virsh("net-start", "default");
    await take(network, 2);
    await take(refresh, 1);
  },
};

/** Lets in-flight replies arrive so they land before the next mark. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 200));

const typeNames = Object.fromEntries(
  Object.entries(NetMessageType).map(([name, value]) => [value, name]),
);
const procedureNames = new Map<number, string>(
  [...Object.values(remoteProcedures), ...Object.values(remoteEvents)].map(
    (procedure) => [
      procedure.number,
      procedure.name.replace("REMOTE_PROC_", ""),
    ],
  ),
);

const describe = (frame: Buffer): string => {
  const { header } = decodeFrame(frame);
  const type = typeNames[header.type] ?? `type ${header.type}`;
  if (header.prog === KEEPALIVE_PROGRAM) {
    return `${type} keepalive ${header.proc === 1 ? "PING" : "PONG"}`;
  }
  const procedure = procedureNames.get(header.proc) ?? `proc ${header.proc}`;
  return `${type} ${procedure} serial ${header.serial} status ${header.status}`;
};

/** Opens a Unix socket path or a `tcp://<host>:<port>` address. */
function openSocket(address: string): Socket {
  if (!address.startsWith("tcp://")) return createConnection({ path: address });
  const { hostname, port } = new URL(address);
  return createConnection({ host: hostname, port: Number(port) });
}

/**
 * Replaces a recorded session start identical to shared-handshake.fixture
 * with the `handshake` step. The handshake scenario itself stays explicit.
 */
function collapseSharedHandshake(lines: string[]): string[] {
  const shared = readFileSync(
    join(__dirname, "..", "..", "fixtures", "shared-handshake.fixture"),
    "utf8",
  )
    .split("\n")
    .filter((line) => line.startsWith("tx ") || line.startsWith("rx "));
  const matches = shared.every((line, index) => lines[index] === line);
  return matches && lines.length > shared.length
    ? ["handshake", ...lines.slice(shared.length)]
    : lines;
}

function tap(address: string, recording: Recording): Duplex {
  const socket = openSocket(address);
  const outgoing = new FrameDecoder();
  const incoming = new FrameDecoder();
  const record = (direction: "tx" | "rx", frames: Buffer[]): void => {
    for (const frame of frames) {
      recording.lines.push(
        `${direction} ${frame.toString("hex")} # ${describe(frame)}`,
      );
    }
  };
  const duplex = new Duplex({
    read: () => {},
    write: (chunk: Buffer, _encoding, callback) => {
      record("tx", [...outgoing.push(chunk)]);
      socket.write(chunk, callback);
    },
    destroy: (error, callback) => {
      socket.destroy();
      callback(error);
    },
  });
  socket.on("data", (chunk: Buffer) => {
    record("rx", [...incoming.push(chunk)]);
    duplex.push(chunk);
  });
  socket.on("end", () => duplex.push(null));
  socket.on("error", (error) => duplex.destroy(error));
  return duplex;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const uriFlag = args.indexOf("--uri");
  const uriOverride = uriFlag === -1 ? undefined : args[uriFlag + 1];
  if (uriFlag !== -1) args.splice(uriFlag, 2);
  const [socketPath, name, output] = args;
  const scenario = name === undefined ? undefined : scenarios[name];
  if (socketPath === undefined || name === undefined || !scenario) {
    throw new Error(
      `usage: record <socket|tcp://host:port> <${Object.keys(scenarios).join("|")}> [output] [--uri <uri>]`,
    );
  }
  const recording: Recording = {
    lines: [],
    mark: (label) => recording.lines.push(`@ ${label}`),
  };
  const { uri: scenarioUri, run } =
    typeof scenario === "function"
      ? { uri: "test:///default", run: scenario }
      : scenario;
  const uri = uriOverride ?? scenarioUri;
  const client = await connect(tap(socketPath, recording), { uri });
  const virshUri = socketPath.startsWith("tcp://")
    ? `test+tcp://${new URL(socketPath).host}/default`
    : `test+unix:///default?socket=${socketPath}`;
  await run(client, recording, {
    virsh: async (...args) => {
      await promisify(execFile)("virsh", ["-c", virshUri, ...args]);
    },
  });
  await client.close();
  const version = [1_000_000, 1_000, 1]
    .map((unit) => Math.floor(client.libVersion / unit) % 1_000)
    .join(".");
  const lines =
    name === "handshake-none"
      ? recording.lines
      : collapseSharedHandshake(recording.lines);
  const header = `# Recorded from libvirt ${version} (${uri}): ${name}.`;
  writeFileSync(
    output ?? join(__dirname, "..", "..", "fixtures", `${name}.fixture`),
    `${header}\n${lines.join("\n")}\n`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
