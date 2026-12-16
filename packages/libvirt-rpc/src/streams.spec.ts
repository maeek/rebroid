import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { finished, pipeline } from "node:stream/promises";
import { once } from "node:events";
import { setImmediate as tick } from "node:timers/promises";
import {
  connect,
  ConnectionClosedError,
  DomainEventID,
  ErrorDomain,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  openDedicatedStream,
  StreamOverflowError,
} from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

const open = (daemon: ReplayDaemon): Promise<LibvirtClient> =>
  connect(daemon.duplex, { uri: "test:///default", keepalive: false });

/** Sessions recorded against a directory pool on qemu:///session. */
const openSession = (daemon: ReplayDaemon): Promise<LibvirtClient> =>
  connect(daemon.duplex, { uri: "qemu:///session" });

const vol = { pool: "rpc", name: "disk.img", key: "/pool/disk.img" };
const dom = {
  name: "test",
  uuid: Buffer.from("6695eb01f6a4830479aa97f2502e193f", "hex"),
  id: 1,
};

const STORAGE_VOL_UPLOAD = 208;
const STORAGE_VOL_DOWNLOAD = 209;
const CONTINUE = 2;

const fixtureText = (name: string): string =>
  readFileSync(join(__dirname, "..", "fixtures", `${name}.fixture`), "utf8");

/** A keepalive PING as the client sends it (serial 0). */
const PING =
  "0000001c6b6565700000000100000001000000020000000000000000 # client PING";

/** The first line of `text` that matches `pattern`. */
function lineMatching(text: string, pattern: RegExp): string {
  const line = text.split("\n").find((candidate) => pattern.test(candidate));
  if (line === undefined) throw new Error(`no fixture line matches ${pattern}`);
  return line;
}

/** The fixture's lines before the first one that matches `pattern`. */
function linesBefore(text: string, pattern: RegExp): string[] {
  const lines = text.split("\n");
  return lines.slice(
    0,
    lines.findIndex((line) => pattern.test(line)),
  );
}

/** One STREAM frame as fixture hex, built by hand from the RPC header layout. */
function streamFrame(
  procedure: number,
  serial: number,
  status: number,
  payload: Buffer = Buffer.alloc(0),
): string {
  const header = Buffer.alloc(28);
  header.writeUInt32BE(28 + payload.length, 0);
  header.writeUInt32BE(0x20008086, 4); // REMOTE_PROGRAM
  header.writeUInt32BE(1, 8);
  header.writeUInt32BE(procedure, 12);
  header.writeUInt32BE(3, 16); // STREAM
  header.writeUInt32BE(serial, 20);
  header.writeUInt32BE(status, 24);
  return Buffer.concat([header, payload]).toString("hex");
}

describe("streams", () => {
  it("upload resolves only after the daemon confirms the finish", async () => {
    const daemon = ReplayDaemon.fromFixture("upload-finish");
    const client = await openSession(daemon);

    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    let finished = false;
    const upload = pipeline(
      Readable.from([Buffer.from("hello libvirt\n")]),
      stream,
    ).then(() => {
      finished = true;
    });
    await daemon.reached("finishing");
    await tick();
    assert.equal(finished, false);
    daemon.resume();
    await upload;

    await client.close();
    await daemon.done();
  });

  it("upload splits writes into chunks of at most 256 KiB", async () => {
    const data = Buffer.alloc(300 * 1024, 0xab);
    const daemon = ReplayDaemon.fromText(
      fixtureText("upload-finish").replace(
        /^tx \S+ # STREAM \S+ serial 5 status 2$/m,
        [
          `tx ${streamFrame(STORAGE_VOL_UPLOAD, 5, CONTINUE, data.subarray(0, 256 * 1024))}`,
          `tx ${streamFrame(STORAGE_VOL_UPLOAD, 5, CONTINUE, data.subarray(256 * 1024))}`,
        ].join("\n"),
      ),
    );
    const client = await openSession(daemon);

    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    const upload = pipeline(Readable.from([data]), stream);
    await daemon.reached("finishing");
    daemon.resume();
    await upload;

    await client.close();
    await daemon.done();
  });

  it("download ends only after the daemon confirms the finish", async () => {
    const daemon = ReplayDaemon.fromFixture("download-finish");
    const client = await openSession(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    let ended = false;
    const download = buffer(stream).then((data) => {
      ended = true;
      return data;
    });
    await daemon.reached("finishing");
    await tick();
    assert.equal(ended, false);
    daemon.resume();
    assert.equal((await download).toString(), "hello libvirt\n");

    await client.close();
    await daemon.done();
  });

  it("download pauses the transport while its reader is behind", async () => {
    const chunks = [1, 2, 3, 4].map((n) => Buffer.alloc(256 * 1024, n));
    const daemon = ReplayDaemon.fromText(
      fixtureText("download-finish").replace(
        /^rx \S+ # STREAM \S+ serial 5 status 2$/m,
        chunks
          .map(
            (chunk) =>
              `rx ${streamFrame(STORAGE_VOL_DOWNLOAD, 5, CONTINUE, chunk)}`,
          )
          .join("\n"),
      ),
    );
    const client = await openSession(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    await tick();
    assert.equal(daemon.duplex.isPaused(), true);
    assert.ok(stream.readableLength < 2 * 256 * 1024);

    const download = buffer(stream);
    await daemon.reached("finishing");
    assert.equal(daemon.duplex.isPaused(), false);
    daemon.resume();
    assert.ok((await download).equals(Buffer.concat(chunks)));

    await client.close();
    await daemon.done();
  });

  it("a paused download keeps pinging so the daemon does not drop the connection", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const keepalive = { interval: 1_000, count: 3 };
    const pings = 8;
    const chunks = [1, 2, 3, 4].map((n) => Buffer.alloc(256 * 1024, n));
    const base = fixtureText("download-finish");
    // The daemon drops a client that sends nothing for `count` intervals
    // (virkeepalive.c), so a paused client has to ping on its own: more
    // intervals pass than the daemon tolerates silence.
    const finish = lineMatching(
      base,
      /^tx \S+ # STREAM STORAGE_VOL_DOWNLOAD serial 5 status 0$/,
    );
    const daemon = ReplayDaemon.fromText(
      base
        .replace(
          /^rx \S+ # STREAM \S+ serial 5 status 2$/m,
          chunks
            .map(
              (chunk) =>
                `rx ${streamFrame(STORAGE_VOL_DOWNLOAD, 5, CONTINUE, chunk)}`,
            )
            .join("\n"),
        )
        .replace(finish, `${`tx ${PING}\n`.repeat(pings)}${finish}`),
    );
    const client = await connect(daemon.duplex, {
      uri: "qemu:///session",
      keepalive,
    });
    let closed = false;
    void client.closed.then(() => (closed = true));

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    await tick();
    assert.equal(daemon.duplex.isPaused(), true);
    assert.ok(pings > keepalive.count);
    for (let second = 0; second < pings; second += 1) {
      t.mock.timers.tick(keepalive.interval);
    }
    await tick();
    assert.equal(closed, false);

    const download = buffer(stream);
    await daemon.reached("finishing");
    daemon.resume();
    assert.ok((await download).equals(Buffer.concat(chunks)));

    await client.close();
    await daemon.done();
  });

  it("close resolves while a download holds the transport paused", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const chunks = [1, 2, 3, 4].map((n) => Buffer.alloc(256 * 1024, n));
    const base = fixtureText("download-finish");
    const daemon = ReplayDaemon.fromText(
      [
        ...linesBefore(base, /# REPLY STORAGE_VOL_DOWNLOAD/),
        lineMatching(base, /# REPLY STORAGE_VOL_DOWNLOAD/),
        ...chunks.map(
          (chunk) =>
            `rx ${streamFrame(STORAGE_VOL_DOWNLOAD, 5, CONTINUE, chunk)}`,
        ),
        lineMatching(base, /# CALL CONNECT_CLOSE/),
      ].join("\n"),
    );
    const client = await openSession(daemon);
    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    stream.on("error", () => {});
    await tick();
    assert.equal(daemon.duplex.isPaused(), true);

    const closing = client.close();
    t.mock.timers.tick(60_000);
    await closing;

    const closed = await client.closed;
    assert.equal(closed.reason, "local-close");
    assert.equal(daemon.duplex.destroyed, true);
    await daemon.done();
  });

  it("close resolves when the daemon never answers CONNECT_CLOSE", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const base = fixtureText("handshake-none");
    const daemon = ReplayDaemon.fromText(
      base
        .split("\n")
        .filter((line) => !/^rx .*# REPLY CONNECT_CLOSE/.test(line))
        .join("\n"),
    );
    const client = await connect(daemon.duplex, { uri: "test:///default" });

    const closing = client.close();
    await tick();
    t.mock.timers.tick(60_000);
    await closing;

    assert.equal((await client.closed).reason, "local-close");
    assert.equal(daemon.duplex.destroyed, true);
    await daemon.done();
  });

  it("a download's data may arrive before the call's reply", async () => {
    const base = fixtureText("download-finish");
    const lines = base.split("\n");
    const reply = lines.findIndex((line) =>
      /# REPLY STORAGE_VOL_DOWNLOAD/.test(line),
    );
    // libvirt queues read-stream data ahead of the reply (virnetserverprogram.c).
    [lines[reply], lines[reply + 1]] = [lines[reply + 1]!, lines[reply]!];
    const daemon = ReplayDaemon.fromText(lines.join("\n"));
    const client = await openSession(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 14n,
      flags: 0,
    });
    const download = buffer(stream);
    await daemon.reached("finishing");
    daemon.resume();
    assert.equal((await download).toString(), "hello libvirt\n");

    await client.close();
    await daemon.done();
  });

  it("destroying an upload stops a write that is waiting for the transport to drain", async () => {
    const data = Buffer.alloc(300 * 1024, 0xab);
    const base = fixtureText("upload-abort");
    const daemon = ReplayDaemon.fromText(
      [
        ...linesBefore(base, /# STREAM STORAGE_VOL_UPLOAD serial 5 status 2/),
        `tx ${streamFrame(STORAGE_VOL_UPLOAD, 5, CONTINUE, data.subarray(0, 256 * 1024))}`,
        lineMatching(base, /# STREAM STORAGE_VOL_UPLOAD serial 5 status 1/),
        lineMatching(
          base,
          /^rx \S+ # STREAM STORAGE_VOL_UPLOAD serial 5 status 0/,
        ),
        lineMatching(base, /# CALL CONNECT_CLOSE/),
        lineMatching(base, /# REPLY CONNECT_CLOSE/),
      ].join("\n"),
    );
    const client = await openSession(daemon);
    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });

    // The transport asks for a drain after every frame, as a socket does.
    const write = daemon.duplex.write.bind(daemon.duplex) as (
      ...args: unknown[]
    ) => boolean;
    daemon.duplex.write = ((...args: unknown[]) => {
      write(...args);
      setImmediate(() => daemon.duplex.emit("drain"));
      return false;
    }) as typeof daemon.duplex.write;
    stream.write(data);
    stream.destroy();
    await once(stream, "close");
    await tick();
    await tick();
    await tick();

    await client.close();
    await daemon.done();
  });

  it("destroys a console whose unread output outgrows the buffer cap", async () => {
    const base = fixtureText("console-duplex");
    const chunk = Buffer.alloc(256 * 1024, 0x41);
    const daemon = ReplayDaemon.fromText(
      [
        ...linesBefore(
          base,
          /# STREAM DOMAIN_OPEN_CONSOLE serial 4 status 2 guest output/,
        ),
        "@ output",
        // The 17th chunk takes the unread output past 4 MiB.
        ...Array.from(
          { length: 17 },
          () => `rx ${streamFrame(201, 4, CONTINUE, chunk)}`,
        ),
        // The abort the client sends once it destroys the stream.
        `tx ${streamFrame(201, 4, 1)}`,
        // Output already in flight is dropped.
        ...Array.from(
          { length: 3 },
          () => `rx ${streamFrame(201, 4, CONTINUE, chunk)}`,
        ),
        `rx ${streamFrame(201, 4, 0)}`,
        lineMatching(base, /# CALL CONNECT_CLOSE/),
        lineMatching(base, /# REPLY CONNECT_CLOSE/),
      ].join("\n"),
    );
    const client = await open(daemon);
    const { stream } = await client.domainOpenConsole({
      dom,
      devName: null,
      flags: 0,
    });

    await daemon.reached("output");
    const overflow = once(stream, "error");
    daemon.resume();
    const [error] = (await overflow) as [unknown];
    assert.ok(error instanceof StreamOverflowError);
    assert.equal(error.limit, 4 * 1024 * 1024);

    await client.close();
    await daemon.done();
  });

  it("destroying an upload aborts it on the daemon", async () => {
    const daemon = ReplayDaemon.fromFixture("upload-abort");
    const client = await openSession(daemon);

    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    stream.write(Buffer.from("partial"));
    stream.destroy();
    const type = client.connectGetType();
    await once(stream, "close");
    assert.deepEqual(await type, { type: "QEMU" });

    await client.close();
    await daemon.done();
  });

  it("destroying a download aborts it and drops data still in flight", async () => {
    const daemon = ReplayDaemon.fromFixture("download-abort");
    const client = await open(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    await daemon.reached("reading");
    const [first] = (await once(stream, "data")) as [Buffer];
    assert.equal(first.toString(), "first");
    daemon.resume();
    stream.destroy();
    const type = client.connectGetType();
    await finished(stream).catch(() => {});
    assert.deepEqual(await type, { type: "TEST" });

    await client.close();
    await daemon.done();
  });

  it("upload fails with the daemon's stream error", async () => {
    const daemon = ReplayDaemon.fromFixture("upload-daemon-error");
    const client = await connect(daemon.duplex, { uri: "storage:///system" });

    const { stream } = await client.storageVolUpload({
      vol,
      offset: 0n,
      length: 4n,
      flags: 0,
    });
    const error = await pipeline(
      Readable.from([Buffer.from("more than four bytes")]),
      stream,
    ).then(
      () => assert.fail("upload resolved"),
      (reason: unknown) => reason,
    );
    assert.ok(error instanceof LibvirtError);
    assert.deepEqual(
      {
        code: error.code,
        domain: error.domain,
        message: error.message,
        int1: error.int1,
      },
      {
        code: ErrorNumber.ERR_SYSTEM_ERROR,
        domain: ErrorDomain.STREAMS,
        message: "cannot write to stream: No space left on device",
        int1: 28,
      },
    );
    assert.deepEqual(await client.connectGetType(), { type: "storage" });

    await client.close();
    await daemon.done();
  });

  it("download fails with the daemon's stream error", async () => {
    const daemon = ReplayDaemon.fromFixture("download-daemon-error");
    const client = await open(daemon);

    const { stream } = await client.storageVolDownload({
      vol,
      offset: 0n,
      length: 0n,
      flags: 0,
    });
    const error = await buffer(stream).then(
      () => assert.fail("download resolved"),
      (reason: unknown) => reason,
    );
    assert.ok(error instanceof LibvirtError);
    assert.equal(error.message, "cannot read from stream: Input/output error");
    assert.deepEqual(await client.connectGetType(), { type: "TEST" });

    await client.close();
    await daemon.done();
  });

  it("console carries data both ways and ends when the client finishes", async () => {
    const daemon = ReplayDaemon.fromFixture("console-duplex");
    const client = await open(daemon);

    const { stream } = await client.domainOpenConsole({
      dom,
      devName: null,
      flags: 0,
    });
    await daemon.reached("prompt");
    const received: string[] = [];
    stream.on("data", (chunk: Buffer) => received.push(chunk.toString()));
    await tick();
    assert.deepEqual(received, ["login: "]);
    daemon.resume();
    stream.end("root\n");
    await finished(stream);
    assert.deepEqual(received, ["login: ", "root\r\n"]);

    await client.close();
    await daemon.done();
  });

  it("console ends both ways when the guest hangs up", async () => {
    const daemon = ReplayDaemon.fromFixture("console-hangup");
    const client = await open(daemon);

    const { stream } = await client.domainOpenConsole({
      dom,
      devName: null,
      flags: 0,
    });
    assert.equal((await buffer(stream)).toString(), "bye\r\n");
    await finished(stream);
    assert.equal(stream.writableFinished, true);

    await client.close();
    await daemon.done();
  });

  it("refuses a download on a busy connection unless the caller overrides it", async () => {
    const daemon = ReplayDaemon.fromFixture("shared-connection");
    const client = await open(daemon);
    const download = { vol, offset: 0n, length: 0n, flags: 0 };

    const hostname = client.connectGetHostname();
    await assert.rejects(client.storageVolDownload(download), {
      message: /dedicated connection/,
    });
    const consoleCall = client.domainOpenConsole({
      dom,
      devName: null,
      flags: 0,
    });
    const downloadCall = client.storageVolDownload(download, {
      allowSharedConnection: true,
    });
    assert.deepEqual(await hostname, { hostname: "host.example" });
    const { stream: console } = await consoleCall;
    const { stream } = await downloadCall;
    await assert.rejects(client.storageVolDownload(download), {
      message: /dedicated connection/,
    });
    assert.equal((await buffer(stream)).toString(), "hello libvirt\n");
    console.destroy();

    await client.close();
    await daemon.done();
  });

  it("connection loss fails open streams and pending stream calls with one error", async () => {
    const daemon = ReplayDaemon.fromFixture("stream-connection-loss");
    const client = await open(daemon);
    const args = { vol, offset: 0n, length: 0n, flags: 0 };

    const { stream } = await client.storageVolUpload(args);
    const streamError = once(stream, "error");
    const download = client.storageVolDownload(args, {
      allowSharedConnection: true,
    });
    const downloadError = download.then(
      () => assert.fail("download resolved"),
      (reason: unknown) => reason,
    );
    const closed = await client.closed;
    assert.ok(closed instanceof ConnectionClosedError);
    assert.equal(closed.reason, "socket-closed");
    assert.deepEqual(await streamError, [closed]);
    assert.equal(await downloadError, closed);

    await daemon.done();
  });

  it("aborting a stream call stops waiting and aborts a stream opened late", async () => {
    const daemon = ReplayDaemon.fromFixture("stream-call-aborted");
    const client = await open(daemon);
    const controller = new AbortController();

    const download = client.storageVolDownload(
      { vol, offset: 0n, length: 0n, flags: 0 },
      { signal: controller.signal },
    );
    await daemon.reached("sent");
    controller.abort();
    await assert.rejects(download, { name: "AbortError" });
    daemon.resume();
    assert.deepEqual(await client.connectGetType(), { type: "TEST" });

    await client.close();
    await daemon.done();
  });

  it("a dedicated stream connection skips keepalive and closes when its stream ends", async () => {
    const daemon = ReplayDaemon.fromFixture("dedicated-download");

    const { stream } = await openDedicatedStream(
      (options) => connect(daemon.duplex, options),
      { uri: "qemu:///session" },
      (client) =>
        client.storageVolDownload({ vol, offset: 0n, length: 14n, flags: 0 }),
    );
    const download = buffer(stream);
    await daemon.reached("finishing");
    daemon.resume();
    assert.equal((await download).toString(), "hello libvirt\n");

    await daemon.done();
  });

  it("a dedicated stream connection opts in to keepalive when asked", async () => {
    const daemon = ReplayDaemon.fromFixture("download-finish");

    const { stream } = await openDedicatedStream(
      (options) => connect(daemon.duplex, options),
      { uri: "qemu:///session", keepalive: { interval: 5_000, count: 5 } },
      (client) =>
        client.storageVolDownload({ vol, offset: 0n, length: 14n, flags: 0 }),
    );
    const download = buffer(stream);
    await daemon.reached("finishing");
    daemon.resume();
    assert.equal((await download).toString(), "hello libvirt\n");

    await daemon.done();
  });

  it("a dedicated stream connection closes when the stream call fails", async () => {
    const daemon = ReplayDaemon.fromFixture("dedicated-stream-error");

    await assert.rejects(
      openDedicatedStream(
        (options) => connect(daemon.duplex, options),
        { uri: "test:///default" },
        (client) =>
          client.storageVolDownload({
            vol: { pool: "rpc", name: "missing.img", key: "/pool/missing.img" },
            offset: 0n,
            length: 0n,
            flags: 0,
          }),
      ),
      { code: ErrorNumber.ERR_NO_STORAGE_VOL },
    );

    await daemon.done();
  });

  it("refuses a download on a connection with event subscriptions", async () => {
    const daemon = ReplayDaemon.fromFixture("domain-events-lifecycle");
    const client = await connect(daemon.duplex, { uri: "test:///default" });

    const events = await client.domainEvents(DomainEventID.LIFECYCLE);
    await daemon.reached("registered");
    await assert.rejects(
      client.storageVolDownload({ vol, offset: 0n, length: 0n, flags: 0 }),
      { message: /dedicated connection/ },
    );
    daemon.resume();
    let received = 0;
    for await (const _event of events) {
      received += 1;
      if (received === 2) break;
    }

    await client.close();
    await daemon.done();
  });
});
