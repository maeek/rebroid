// Throwaway libvirt RPC client runtime: framing, serials, replies, errors,
// keepalive, events and streams. Generated procedures sit on top of it.
import { connect as netConnect, type Socket } from 'node:net';
import { Duplex } from 'node:stream';
import { XdrReader, XdrWriter } from './xdr.ts';
import {
  REMOTE_PROGRAM,
  REMOTE_PROTOCOL_VERSION,
  RemoteProcedures,
  decError,
  eventDecoders,
  procedures,
  type CallOptions,
  type Error as RemoteError,
  type LibvirtStream,
  type Transport,
} from './gen/remote.ts';

const KEEPALIVE_PROGRAM = 0x6b656570;
const KEEPALIVE_PING = 1;
const KEEPALIVE_PONG = 2;
const VIR_DRV_FEATURE_PROGRAM_KEEPALIVE = 10;
const HEADER_LEN = 28; // length word + 6 x u32
const STREAM_CHUNK = 262120; // VIR_NET_MESSAGE_LEGACY_PAYLOAD_MAX

const MessageType = { Call: 0, Reply: 1, Message: 2, Stream: 3, CallWithFds: 4, ReplyWithFds: 5, StreamHole: 6 } as const;
const Status = { Ok: 0, Error: 1, Continue: 2 } as const;
type Status = (typeof Status)[keyof typeof Status];

interface Header { prog: number; vers: number; proc: number; type: number; serial: number; status: number }

export class LibvirtError extends Error {
  readonly code: number;
  readonly domain: number;
  readonly level: number;
  constructor(e: RemoteError) {
    super(e.message ?? `libvirt error ${e.code}`);
    this.name = 'LibvirtError';
    this.code = e.code;
    this.domain = e.domain;
    this.level = e.level;
  }
}

export class ConnectionClosedError extends Error {}

type Pending = {
  resolve: (payload: Buffer) => void;
  reject: (err: Error) => void;
};

export type Recorder = (direction: 'tx' | 'rx', frame: Buffer) => void;

export interface ConnectOptions {
  socketPath: string;
  uri: string;
  readOnly?: boolean;
  keepalive?: { intervalMs: number; count: number } | false;
  record?: Recorder;
}

class RpcStream extends Duplex implements LibvirtStream {
  readonly kind: 'read' | 'write' | 'duplex';
  private readonly client: LibvirtClient;
  private readonly proc: number;
  private readonly serial: number;
  finished = false;
  private finishWaiter: ((err?: Error) => void) | null = null;

  constructor(client: LibvirtClient, proc: number, serial: number, kind: 'read' | 'write' | 'duplex') {
    super({ allowHalfOpen: true, readableHighWaterMark: 1 << 20 });
    this.client = client;
    this.proc = proc;
    this.serial = serial;
    this.kind = kind;
    if (kind === 'read') this.end();
    if (kind === 'write') this.push(null);
  }

  // Data from the daemon. Backpressure: libvirt has no per-stream window, so
  // the only lever is to stop reading the socket, which stalls every call on
  // this connection. Bulk streams therefore belong on their own connection.
  onData(chunk: Buffer): void {
    if (!this.push(chunk)) this.client.pauseReading();
  }

  override _read(): void {
    this.client.resumeReading();
  }

  onEof(): void {
    // Daemon sent read-EOF (empty CONTINUE). Answer with finish; daemon confirms with OK.
    this.push(null);
    if (this.kind === 'read') this.client.sendStreamPacket(this.proc, this.serial, Status.Ok);
  }

  onFinishConfirmed(): void {
    this.finished = true;
    this.client.dropStream(this.serial);
    this.finishWaiter?.();
  }

  onError(err: Error): void {
    this.finished = true;
    this.client.dropStream(this.serial);
    this.finishWaiter?.(err);
    this.destroy(err);
  }

  override _write(chunk: Buffer, _enc: BufferEncoding, cb: (err?: Error | null) => void): void {
    let off = 0;
    const next = (): void => {
      if (off >= chunk.length) return cb();
      const part = chunk.subarray(off, off + STREAM_CHUNK);
      off += part.length;
      if (this.client.sendStreamPacket(this.proc, this.serial, Status.Continue, part)) next();
      else this.client.onceDrain(next);
    };
    next();
  }

  override _final(cb: (err?: Error | null) => void): void {
    this.client.sendStreamPacket(this.proc, this.serial, Status.Ok);
    if (this.finished) return cb();
    this.finishWaiter = (err) => cb(err ?? null);
  }

  override _destroy(err: Error | null, cb: (err?: Error | null) => void): void {
    if (!this.finished) {
      // Abort: a stream packet with status ERROR tells the daemon to abort.
      this.client.sendStreamPacket(this.proc, this.serial, Status.Error);
      this.client.dropStream(this.serial);
    }
    cb(err);
  }
}

export class LibvirtClient implements Transport {
  readonly remote: RemoteProcedures;
  private readonly socket: Socket;
  private readonly record: Recorder | undefined;
  private serial = 0;
  private readonly pending = new Map<number, Pending>();
  private readonly streams = new Map<number, RpcStream>();
  private readonly eventListeners = new Map<number, (msg: unknown) => void>();
  private rx: Buffer = Buffer.alloc(0);
  private closed: Error | null = null;
  private keepaliveTimer: NodeJS.Timeout | null = null;
  private lastRx = Date.now();

  private constructor(socket: Socket, record?: Recorder) {
    this.socket = socket;
    this.record = record;
    this.remote = new RemoteProcedures(this);
    socket.on('data', (d: Buffer) => this.onData(d));
    socket.on('close', () => this.fail(new ConnectionClosedError('libvirt connection closed')));
    socket.on('error', (e) => this.fail(e));
  }

  static async connect(opts: ConnectOptions): Promise<LibvirtClient> {
    const socket = netConnect({ path: opts.socketPath });
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    const client = new LibvirtClient(socket, opts.record);
    try {
      await client.handshake(opts);
    } catch (e) {
      client.close();
      throw e;
    }
    return client;
  }

  private async handshake(opts: ConnectOptions): Promise<void> {
    // Order follows libvirt's remote driver: keepalive probe, auth, open.
    if (opts.keepalive !== false) {
      const ka = opts.keepalive ?? { intervalMs: 5000, count: 5 };
      const { supported } = await this.remote.connectSupportsFeature({ feature: VIR_DRV_FEATURE_PROGRAM_KEEPALIVE });
      if (supported) this.startKeepalive(ka.intervalMs, ka.count);
    }
    const { types } = await this.remote.authList();
    // 0 = none, 1 = sasl, 2 = polkit (remote_auth_type)
    if (types.length > 0 && !types.includes(0)) {
      if (types.includes(2)) {
        const { complete } = await this.remote.authPolkit();
        if (!complete) throw new Error('polkit authentication incomplete');
      } else {
        throw new Error(`unsupported auth types ${types.join(',')} (SASL not implemented)`);
      }
    }
    await this.remote.connectOpen({ name: opts.uri, flags: opts.readOnly ? 1 : 0 });
  }

  private startKeepalive(intervalMs: number, count: number): void {
    this.keepaliveTimer = setInterval(() => {
      const idle = Date.now() - this.lastRx;
      if (idle > intervalMs * (count + 1)) {
        this.fail(new ConnectionClosedError('keepalive timeout'));
        this.socket.destroy();
      } else if (idle >= intervalMs) {
        this.send({ prog: KEEPALIVE_PROGRAM, vers: 1, proc: KEEPALIVE_PING, type: MessageType.Message, serial: 0, status: Status.Ok });
      }
    }, intervalMs);
    this.keepaliveTimer.unref();
  }

  // ---------- Transport ----------
  call(proc: number, enc: ((w: XdrWriter) => void) | null, dec: ((r: XdrReader) => unknown) | null, opts?: CallOptions): Promise<unknown> {
    return this.callRaw(proc, enc, opts).then(({ payload }) => decode(payload, dec));
  }

  async callStream(
    proc: number,
    enc: ((w: XdrWriter) => void) | null,
    dec: ((r: XdrReader) => unknown) | null,
    kind: 'read' | 'write' | 'duplex',
    opts?: CallOptions,
  ): Promise<{ ret: unknown; stream: LibvirtStream }> {
    const { serial, payload } = await this.callRaw(proc, enc, opts, (s) => {
      // Register before the call goes out: stream data can follow the reply immediately.
      this.streams.set(s, new RpcStream(this, proc, s, kind));
    });
    const stream = this.streams.get(serial);
    if (!stream) throw new Error('stream vanished');
    return { ret: decode(payload, dec), stream };
  }

  private callRaw(
    proc: number,
    enc: ((w: XdrWriter) => void) | null,
    opts?: CallOptions,
    beforeSend?: (serial: number) => void,
  ): Promise<{ serial: number; payload: Buffer }> {
    if (this.closed) return Promise.reject(this.closed);
    opts?.signal?.throwIfAborted();
    const serial = ++this.serial;
    const w = new XdrWriter();
    enc?.(w);
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        // libvirt has no cancel for calls: the daemon still runs it and the
        // late reply is dropped. Only the caller stops waiting.
        this.pending.delete(serial);
        this.streams.get(serial)?.destroy();
        reject(opts?.signal?.reason);
      };
      opts?.signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(serial, {
        resolve: (payload) => { opts?.signal?.removeEventListener('abort', onAbort); resolve({ serial, payload }); },
        reject: (err) => { opts?.signal?.removeEventListener('abort', onAbort); this.streams.delete(serial); reject(err); },
      });
      beforeSend?.(serial);
      this.send({ prog: REMOTE_PROGRAM, vers: REMOTE_PROTOCOL_VERSION, proc, type: MessageType.Call, serial, status: Status.Ok }, w.bytes());
    });
  }

  // ---------- events ----------
  async *domainEvents(eventID: number, opts?: CallOptions): AsyncGenerator<{ name: string; msg: unknown }> {
    const queue: { name: string; msg: unknown }[] = [];
    let wake: (() => void) | null = null;
    const { callbackID } = await this.remote.connectDomainEventCallbackRegisterAny({ eventID, dom: null }, opts);
    this.eventListeners.set(callbackID, (msg) => {
      if (msg !== undefined) queue.push(msg as { name: string; msg: unknown });
      wake?.();
    });
    const aborted = new Promise<void>((resolve) => opts?.signal?.addEventListener('abort', () => resolve(), { once: true }));
    try {
      while (!opts?.signal?.aborted && !this.closed) {
        while (queue.length) yield queue.shift()!;
        await Promise.race([new Promise<void>((r) => (wake = r)), aborted]);
        wake = null;
      }
    } finally {
      this.eventListeners.delete(callbackID);
      if (!this.closed) await this.remote.connectDomainEventCallbackDeregisterAny({ callbackID }).catch(() => {});
    }
  }

  // ---------- socket plumbing ----------
  private send(h: Header, payload?: Buffer): boolean {
    const len = HEADER_LEN + (payload?.length ?? 0);
    const frame = Buffer.allocUnsafe(len);
    frame.writeUInt32BE(len, 0);
    frame.writeUInt32BE(h.prog, 4);
    frame.writeUInt32BE(h.vers, 8);
    frame.writeInt32BE(h.proc, 12);
    frame.writeInt32BE(h.type, 16);
    frame.writeUInt32BE(h.serial, 20);
    frame.writeInt32BE(h.status, 24);
    payload?.copy(frame, HEADER_LEN);
    this.record?.('tx', frame);
    return this.socket.write(frame);
  }

  sendStreamPacket(proc: number, serial: number, status: Status, data?: Buffer): boolean {
    return this.send({ prog: REMOTE_PROGRAM, vers: REMOTE_PROTOCOL_VERSION, proc, type: MessageType.Stream, serial, status }, data);
  }

  onceDrain(fn: () => void): void { this.socket.once('drain', fn); }
  pauseReading(): void { this.socket.pause(); }
  resumeReading(): void { this.socket.resume(); }
  dropStream(serial: number): void { this.streams.delete(serial); }

  private onData(chunk: Buffer): void {
    this.lastRx = Date.now();
    this.rx = this.rx.length ? Buffer.concat([this.rx, chunk]) : chunk;
    while (this.rx.length >= 4) {
      const len = this.rx.readUInt32BE(0);
      if (len < HEADER_LEN || len > 33554432 + 4) {
        this.fail(new Error(`bad packet length ${len}`));
        this.socket.destroy();
        return;
      }
      if (this.rx.length < len) return;
      const frame = this.rx.subarray(0, len);
      this.rx = this.rx.subarray(len);
      this.record?.('rx', Buffer.from(frame));
      this.dispatch(
        {
          prog: frame.readUInt32BE(4),
          vers: frame.readUInt32BE(8),
          proc: frame.readInt32BE(12),
          type: frame.readInt32BE(16),
          serial: frame.readUInt32BE(20),
          status: frame.readInt32BE(24),
        },
        frame.subarray(HEADER_LEN),
      );
    }
  }

  private dispatch(h: Header, payload: Buffer): void {
    if (h.prog === KEEPALIVE_PROGRAM) {
      if (h.proc === KEEPALIVE_PING) {
        this.send({ prog: KEEPALIVE_PROGRAM, vers: 1, proc: KEEPALIVE_PONG, type: MessageType.Message, serial: 0, status: Status.Ok });
      }
      return;
    }
    if (h.prog !== REMOTE_PROGRAM) return; // QEMU/LXC programs not wired in the prototype
    switch (h.type) {
      case MessageType.Reply: {
        const p = this.pending.get(h.serial);
        if (!p) return; // aborted call: late reply dropped
        this.pending.delete(h.serial);
        if (h.status === Status.Error) p.reject(toError(payload));
        else p.resolve(payload);
        return;
      }
      case MessageType.Message: {
        const ev = eventDecoders[h.proc];
        if (!ev) return; // event added in a newer daemon: unknown, ignore
        const msg = decode(payload, ev.decode) as { callbackID?: number };
        if (msg.callbackID !== undefined) this.eventListeners.get(msg.callbackID)?.({ name: ev.name, msg });
        return;
      }
      case MessageType.Stream: {
        const s = this.streams.get(h.serial);
        if (!s) return;
        if (h.status === Status.Continue) {
          if (payload.length === 0) s.onEof();
          else s.onData(Buffer.from(payload));
        } else if (h.status === Status.Ok) s.onFinishConfirmed();
        else s.onError(toError(payload));
        return;
      }
      case MessageType.StreamHole:
        this.streams.get(h.serial)?.onError(new Error('sparse streams not supported'));
        return;
      default:
        return;
    }
  }

  private fail(err: Error): void {
    if (this.closed) return;
    this.closed = err;
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    for (const s of this.streams.values()) s.onError(err);
    for (const l of this.eventListeners.values()) l(undefined);
  }

  async close(): Promise<void> {
    if (!this.closed) await this.remote.connectClose().catch(() => {});
    this.fail(new ConnectionClosedError('closed by client'));
    this.socket.end();
  }

  static procedureName(proc: number): string {
    return procedures[proc]?.name ?? `proc#${proc}`;
  }
}

function decode(payload: Buffer, dec: ((r: XdrReader) => unknown) | null): unknown {
  if (!dec) return undefined;
  const r = new XdrReader(payload);
  const v = dec(r);
  r.done();
  return v;
}

function toError(payload: Buffer): Error {
  try {
    return new LibvirtError(decError(new XdrReader(payload)));
  } catch (e) {
    return new Error(`undecodable libvirt error: ${(e as Error).message}`);
  }
}
