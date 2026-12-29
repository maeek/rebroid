import { ConflictException, Injectable, Logger } from "@nestjs/common";
import type { Socket } from "node:net";
import { attachmentRequestSignal } from "../external-adb/attachment-request-signal";
import { scrcpyServerJar } from "../scrcpy/scrcpy-server-jar";
import { ScrcpySocketConnector } from "../scrcpy/scrcpy-socket-connector";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { AdbService, type AdbChildProcess } from "./adb.service";

/** Below the 7.5 seconds that an operation on an external device may take. */
const operationTimeoutMs = 7_000;
const connectTimeoutMs = 5_000;
/** scrcpy says nothing about a clipboard without text, so silence has to be checked. */
const quietMs = 700;

const getClipboard = Buffer.from([8, 0]);
/** No scrcpy message has this type. The server logs its refusal and exits. */
const refusedMessage = Buffer.from([0xff]);
const refusal = /Control protocol error|Unknown event type/;

const setClipboard = (text: string) => {
  const content = Buffer.from(text, "utf8");
  const header = Buffer.alloc(14);
  header.writeUInt8(9, 0);
  header.writeBigInt64BE(1n, 1);
  header.writeUInt32BE(content.byteLength, 10);
  return Buffer.concat([header, content]);
};

/** The control connection of a scrcpy server that streams nothing. */
class ClipboardConnection {
  private pending: Buffer;
  private texts: string[] = [];
  private closed = false;
  private refused = false;
  private wake: () => void = () => undefined;

  constructor(
    private readonly socket: Socket,
    initialPayload: Buffer,
    server: AdbChildProcess,
  ) {
    this.pending = initialPayload;
    for (const output of [server.stdout, server.stderr]) {
      let line = "";
      output.on("data", (chunk: Buffer) => {
        line = (line + chunk.toString("utf8")).slice(-4_096);
        if (refusal.test(line)) this.refused = true;
        this.wake();
      });
    }
    socket.on("data", (chunk: Buffer) => {
      this.pending = Buffer.concat([this.pending, chunk]);
      this.parse();
      this.wake();
    });
    socket.on("error", () => undefined);
    socket.once("close", () => {
      this.closed = true;
      this.wake();
    });
    this.parse();
    socket.resume();
  }

  set(text: string) {
    this.socket.write(setClipboard(text));
  }

  /** The text on the clipboard, or null when it holds none. */
  async read(signal: AbortSignal) {
    this.socket.write(getClipboard);
    await this.until(
      () => this.texts.length > 0 || this.closed,
      signal,
      quietMs,
    );
    if (!this.texts.length && !this.closed) {
      // The server answers in order: once it refuses this, it has read the clipboard.
      this.socket.write(refusedMessage);
      await this.until(() => this.closed, signal);
    }
    if (this.texts.length) return this.texts[0];
    await this.until(() => this.refused, signal, quietMs);
    if (this.refused) return null;
    throw new ConflictException("The device closed its clipboard connection.");
  }

  private parse() {
    for (;;) {
      const type = this.pending[0];
      if (type === 0 && this.pending.length >= 5) {
        const end = 5 + this.pending.readUInt32BE(1);
        if (this.pending.length < end) return;
        this.texts.push(this.pending.toString("utf8", 5, end));
        this.pending = this.pending.subarray(end);
      } else if (type === 1 && this.pending.length >= 9) {
        this.pending = this.pending.subarray(9);
      } else return;
    }
  }

  private async until(
    done: () => boolean,
    signal: AbortSignal,
    limitMs = operationTimeoutMs,
  ) {
    const deadline = Date.now() + limitMs;
    while (!done() && Date.now() < deadline) {
      signal.throwIfAborted();
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", finish);
          resolve();
        };
        const timer = setTimeout(finish, deadline - Date.now());
        signal.addEventListener("abort", finish, { once: true });
        this.wake = finish;
      });
    }
    signal.throwIfAborted();
  }
}

/**
 * Reads and writes the clipboard of a device without a viewer. Android has no
 * shell command for it: `cmd clipboard` does nothing and still exits with 0. So
 * each operation runs a scrcpy server of its own, with only the control socket.
 */
@Injectable()
export class DeviceClipboard {
  private readonly logger = new Logger(DeviceClipboard.name);
  private readonly sockets = new ScrcpySocketConnector();

  constructor(
    private readonly adb: AdbService,
    private readonly config: SidecarConfigService,
  ) {}

  async read(udid: string, signal?: AbortSignal) {
    const text = await this.connected(udid, signal, (connection, limit) =>
      connection.read(limit),
    );
    return { text: text ?? "", supported: true };
  }

  async write(udid: string, value: string, signal?: AbortSignal) {
    // A lone surrogate does not survive UTF-8, so compare with what is sent.
    const text = Buffer.from(value, "utf8").toString("utf8");
    // scrcpy acknowledges a text that Android refused, so only reading it back tells.
    const stored = await this.connected(udid, signal, (connection, limit) => {
      connection.set(text);
      return connection.read(limit);
    });
    return stored === text
      ? { text, supported: true }
      : { text: "", supported: false };
  }

  private async connected<T>(
    udid: string,
    caller: AbortSignal | undefined,
    use: (connection: ClipboardConnection, signal: AbortSignal) => Promise<T>,
  ) {
    const timeout = AbortSignal.timeout(operationTimeoutMs);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
    const scid = Math.floor(Math.random() * 0x7fffffff)
      .toString(16)
      .padStart(8, "0");
    const jar = scrcpyServerJar(
      udid,
      this.config.externalAdbEnabled ? this.config.sharedSecret : undefined,
    );
    const cleanups: (() => Promise<unknown>)[] = [];
    let connected = false;
    try {
      signal.throwIfAborted();
      await this.adb.ensureConnected(udid);
      cleanups.push(() => this.adb.shell(udid, ["rm", "-f", jar], 3_000));
      await this.adb.pushFile(udid, this.config.scrcpyServerPath, jar);
      signal.throwIfAborted();
      const port = await this.adb.forwardToAvailablePort(
        udid,
        `localabstract:scrcpy_${scid}`,
      );
      cleanups.push(() => this.adb.removeForward(udid, port));
      signal.throwIfAborted();

      let failure: Error | null = null;
      const server = this.launch(udid, scid, jar);
      const ended = () => {
        failure ??= new ConflictException(
          "The clipboard helper did not start on the device.",
        );
      };
      server.once("error", ended);
      server.once("close", ended);
      cleanups.push(async () => {
        // A server that nobody connected to would wait for its client forever.
        if (!connected)
          await this.adb.shellResult(
            udid,
            ["pkill", "-f", `'[c]om.genymobile.scrcpy.Server.*scid=${scid}'`],
            3_000,
          );
        server.kill("SIGKILL");
      });

      const { socket, initialPayload } =
        await this.sockets.connectToForwardedSocket(port, {
          timeoutMs: connectTimeoutMs,
          handshake: true,
          shouldAbort: () =>
            signal.aborted
              ? new Error("Clipboard operation stopped.")
              : failure,
        });
      connected = true;
      cleanups.push(async () => socket.destroy());
      return await use(
        new ClipboardConnection(socket as Socket, initialPayload, server),
        signal,
      );
    } catch (error) {
      if (timeout.aborted && !caller?.aborted)
        throw new ConflictException(
          "The device did not answer the clipboard request in time.",
        );
      throw error;
    } finally {
      // An operation that was cancelled must still remove what it left on the device.
      await attachmentRequestSignal.exit(() => this.cleanUp(udid, cleanups));
    }
  }

  private launch(udid: string, scid: string, jar: string) {
    return this.adb.spawnAdb([
      "-s",
      udid,
      "shell",
      `CLASSPATH=${jar}`,
      "app_process",
      "/",
      "com.genymobile.scrcpy.Server",
      this.config.scrcpyVersion,
      `scid=${scid}`,
      "log_level=warn",
      "video=false",
      "audio=false",
      "control=true",
      "clipboard_autosync=false",
      "cleanup=false",
      "keep_active=false",
      "power_on=false",
      "send_device_meta=false",
      "send_dummy_byte=true",
      "tunnel_forward=true",
    ]);
  }

  private async cleanUp(udid: string, cleanups: (() => Promise<unknown>)[]) {
    for (const cleanup of [...cleanups].reverse()) {
      await cleanup().catch((error: unknown) =>
        this.logger.debug(
          `[${udid}] clipboard cleanup skipped: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
  }
}
