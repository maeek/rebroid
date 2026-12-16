// Replays a recorded libvirt session against the client over a fake Duplex.
//
// Fixture format, one step per line (blank lines and `#` comments ignored,
// anything after the hex is a comment):
//   tx <hex>    the client must write this frame next (serial ignored)
//   rx <hex>    the daemon sends these bytes (serial mapped to the client's)
//   @ <label>   pause until the test calls `resume()`
//   close       the daemon closes the connection
//   handshake   the steps of shared-handshake.fixture: a plain session start
//               (no auth, keepalive supported, test:///default). Fixtures that
//               test the handshake itself spell theirs out.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Duplex } from "node:stream";

export type FixtureStep =
  | { kind: "tx" | "rx"; bytes: Buffer; line: number }
  | { kind: "pause"; label: string; line: number }
  | { kind: "close"; line: number };

const fixturesDirectory = join(__dirname, "..", "..", "fixtures");
const SERIAL_OFFSET = 20;
const HEADER_END = 28;

const SHARED_HANDSHAKE = "shared-handshake";

function parseFixture(text: string): FixtureStep[] {
  const steps: FixtureStep[] = [];
  text.split("\n").forEach((raw, index) => {
    const line = index + 1;
    const content = raw.trim();
    if (content === "" || content.startsWith("#")) return;
    const [kind, argument] = content.split(/\s+/);
    if (kind === "handshake" && argument === undefined) {
      steps.push(...loadFixture(SHARED_HANDSHAKE));
    } else if ((kind === "tx" || kind === "rx") && argument !== undefined) {
      if (!/^([0-9a-f]{2})+$/.test(argument)) {
        throw new Error(`fixture line ${line}: invalid hex`);
      }
      steps.push({ kind, bytes: Buffer.from(argument, "hex"), line });
    } else if (kind === "@" && argument !== undefined) {
      steps.push({ kind: "pause", label: argument, line });
    } else if (kind === "close") {
      steps.push({ kind: "close", line });
    } else {
      throw new Error(`fixture line ${line}: cannot parse "${content}"`);
    }
  });
  return steps;
}

function loadFixture(name: string): FixtureStep[] {
  return parseFixture(
    readFileSync(join(fixturesDirectory, `${name}.fixture`), "utf8"),
  );
}

const describeFrame = (frame: Buffer): string => {
  if (frame.length < HEADER_END) return frame.toString("hex");
  const words = [4, 8, 12, 16, 20, 24].map((offset) =>
    frame.readUInt32BE(offset),
  );
  const [prog, vers, proc, type, serial, status] = words;
  return `prog=${prog} vers=${vers} proc=${proc} type=${type} serial=${serial} status=${status} payload=${frame.subarray(HEADER_END).toString("hex")}`;
};

const withSerial = (frame: Buffer, serial: number): Buffer => {
  const copy = Buffer.from(frame);
  copy.writeUInt32BE(serial, SERIAL_OFFSET);
  return copy;
};

/** A scripted daemon on the far side of a Duplex handed to the client. */
export class ReplayDaemon {
  readonly duplex: Duplex;
  readonly #steps: FixtureStep[];
  readonly #serials = new Map<number, number>();
  readonly #pauses = new Map<string, () => void>();
  #position = 0;
  #paused = false;
  #pausedAt: string | null = null;
  #pending = Buffer.alloc(0);
  #failure: Error | null = null;
  #settle: { resolve: () => void; reject: (error: Error) => void } | null =
    null;

  constructor(steps: FixtureStep[]) {
    this.#steps = steps;
    this.duplex = new Duplex({
      read: () => {},
      write: (chunk: Buffer, _encoding, callback) => {
        this.#receive(chunk);
        callback();
      },
    });
    this.duplex.on("close", () => {
      const step = this.#steps[this.#position];
      if (step !== undefined && !this.#failure) {
        this.#fail(
          new Error(`client closed the transport before line ${step.line}`),
        );
      }
    });
    setImmediate(() => this.#advance());
  }

  static fromFixture(name: string): ReplayDaemon {
    return new ReplayDaemon(loadFixture(name));
  }

  /** Replays fixture text built by a test, for sessions too large to commit. */
  static fromText(text: string): ReplayDaemon {
    return new ReplayDaemon(parseFixture(text));
  }

  /** Resolves when the replay reaches `@ <label>`. */
  reached(label: string): Promise<void> {
    if (this.#pausedAt === label) return Promise.resolve();
    return new Promise((resolve) => this.#pauses.set(label, resolve));
  }

  /** Continues after a pause, sending the daemon's next frames at once. */
  resume(): void {
    this.#paused = false;
    this.#pausedAt = null;
    this.#advance();
  }

  /** Resolves once every step ran; rejects on the first mismatch. */
  done(): Promise<void> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (this.#position >= this.#steps.length) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.#settle = { resolve, reject };
    });
  }

  #receive(chunk: Buffer): void {
    this.#pending = Buffer.concat([this.#pending, chunk]);
    while (this.#pending.length >= 4) {
      const length = this.#pending.readUInt32BE(0);
      if (this.#pending.length < length) return;
      const frame = this.#pending.subarray(0, length);
      this.#pending = this.#pending.subarray(length);
      this.#expect(Buffer.from(frame));
    }
  }

  #expect(frame: Buffer): void {
    if (this.#failure) return;
    const step = this.#steps[this.#position];
    if (step?.kind !== "tx" || this.#paused) {
      const where = step
        ? `line ${step.line} (${step.kind})`
        : "end of fixture";
      this.#fail(
        new Error(`unexpected write at ${where}: ${describeFrame(frame)}`),
      );
      return;
    }
    const recordedSerial =
      step.bytes.length >= HEADER_END
        ? step.bytes.readUInt32BE(SERIAL_OFFSET)
        : 0;
    const actualSerial =
      frame.length >= HEADER_END ? frame.readUInt32BE(SERIAL_OFFSET) : 0;
    const expected =
      step.bytes.length >= HEADER_END
        ? withSerial(step.bytes, actualSerial)
        : step.bytes;
    if (!expected.equals(frame)) {
      this.#fail(
        new Error(
          `line ${step.line}: client wrote\n  ${describeFrame(frame)}\nexpected\n  ${describeFrame(expected)}`,
        ),
      );
      return;
    }
    this.#serials.set(recordedSerial, actualSerial);
    this.#position += 1;
    setImmediate(() => this.#advance());
  }

  #advance(): void {
    while (!this.#failure && !this.#paused) {
      const step = this.#steps[this.#position];
      if (step === undefined) {
        this.#settle?.resolve();
        return;
      }
      if (step.kind === "tx") return;
      this.#position += 1;
      if (step.kind === "pause") {
        this.#paused = true;
        this.#pausedAt = step.label;
        this.#pauses.get(step.label)?.();
      } else if (step.kind === "close") {
        this.duplex.push(null);
      } else {
        this.duplex.push(this.#mapSerial(step.bytes));
      }
    }
  }

  #mapSerial(bytes: Buffer): Buffer {
    if (bytes.length < HEADER_END || bytes.readUInt32BE(0) !== bytes.length) {
      return bytes;
    }
    const actual = this.#serials.get(bytes.readUInt32BE(SERIAL_OFFSET));
    return actual === undefined ? bytes : withSerial(bytes, actual);
  }

  #fail(error: Error): void {
    this.#failure = error;
    this.#settle?.reject(error);
    if (!this.duplex.destroyed) this.duplex.destroy(error);
  }
}
