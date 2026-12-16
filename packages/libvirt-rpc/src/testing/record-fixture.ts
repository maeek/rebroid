// Records a fixture from a real libvirt daemon:
//
//   pnpm --filter @rebroid/libvirt-rpc record <socket> <scenario> [output]
//
// The client runs a scripted scenario over a tap on the Unix socket; every
// frame either side sends becomes a `tx`/`rx` line with a short description.
// The output defaults to fixtures/<scenario>.fixture.
//
// Most scenarios open test:///default. The stream scenarios open
// qemu:///session and need a started directory pool named "rpc" holding a
// raw volume "disk.img" of at least 4 KiB.
import { writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { Duplex, Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { connect, type LibvirtClient } from "../client";
import { decodeFrame, FrameDecoder } from "../framing";
import {
  KEEPALIVE_PROGRAM,
  NetMessageType,
  remoteProcedures,
} from "../generated/protocol";

interface Recording {
  lines: string[];
  mark(label: string): void;
}

type Run = (client: LibvirtClient, recording: Recording) => Promise<void>;
type Scenario = Run | { uri: string; run: Run };

/** The pool and name select the volume; the daemon ignores the key. */
const vol = { pool: "rpc", name: "disk.img", key: "/pool/disk.img" };

const session = (run: Run): Scenario => ({ uri: "qemu:///session", run });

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
};

const typeNames = Object.fromEntries(
  Object.entries(NetMessageType).map(([name, value]) => [value, name]),
);
const procedureNames = new Map<number, string>(
  Object.values(remoteProcedures).map((procedure) => [
    procedure.number,
    procedure.name.replace("REMOTE_PROC_", ""),
  ]),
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

function tap(path: string, recording: Recording): Duplex {
  const socket = createConnection({ path });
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
      record("tx", outgoing.push(chunk));
      socket.write(chunk, callback);
    },
    destroy: (error, callback) => {
      socket.destroy();
      callback(error);
    },
  });
  socket.on("data", (chunk: Buffer) => {
    record("rx", incoming.push(chunk));
    duplex.push(chunk);
  });
  socket.on("end", () => duplex.push(null));
  socket.on("error", (error) => duplex.destroy(error));
  return duplex;
}

async function main(): Promise<void> {
  const [socketPath, name, output] = process.argv.slice(2);
  const scenario = name === undefined ? undefined : scenarios[name];
  if (socketPath === undefined || name === undefined || !scenario) {
    throw new Error(
      `usage: record <socket> <${Object.keys(scenarios).join("|")}> [output]`,
    );
  }
  const recording: Recording = {
    lines: [],
    mark: (label) => recording.lines.push(`@ ${label}`),
  };
  const { uri, run } =
    typeof scenario === "function"
      ? { uri: "test:///default", run: scenario }
      : scenario;
  const client = await connect(tap(socketPath, recording), { uri });
  await run(client, recording);
  await client.close();
  const version = [1_000_000, 1_000, 1]
    .map((unit) => Math.floor(client.libVersion / unit) % 1_000)
    .join(".");
  const header = `# Recorded from libvirt ${version} (${uri}): ${name}.`;
  writeFileSync(
    output ?? join(__dirname, "..", "..", "fixtures", `${name}.fixture`),
    `${header}\n${recording.lines.join("\n")}\n`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
