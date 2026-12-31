import { once } from 'node:events';
import { createServer, type Server } from 'node:net';
import { duplexPair, type Duplex } from 'node:stream';
import {
  connect,
  DomainControlState,
  ErrorNumber,
  remoteProcedures,
  type ConnectOptions,
} from '@rebroid/libvirt-rpc';
import { productionVersionPolicy } from '../connection/host-info';
import type { HostTransport } from '../connection/host-transport';
import { uuidBytes } from '../inventory/uuid';

type Procedure = keyof typeof remoteProcedures;

const procedureOf = new Map<number, Procedure>(
  Object.entries(remoteProcedures).map(([name, { number }]) => [
    number,
    name as Procedure,
  ]),
);

/** libvirtd's `max_client_requests`: with this many waiting it stops reading the connection. */
const MAX_CLIENT_REQUESTS = 5;

const REMOTE_PROGRAM = remoteProcedures.connectOpen.program;
const KEEPALIVE_PROGRAM = 0x6b656570;
const LIFECYCLE_EVENT = 318;
const Type = { call: 0, reply: 1, message: 2, stream: 3 } as const;
const Status = { ok: 0, error: 1, continue: 2 } as const;

// The values of a reply, in XDR (RFC 4506).
const int = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32BE(value);
  return bytes;
};
const hyper = (value: bigint): Buffer => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigInt64BE(value);
  return bytes;
};
const text = (value: string): Buffer => {
  const bytes = Buffer.from(value);
  const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4);
  return Buffer.concat([int(bytes.length), bytes, padding]);
};
const list = (items: readonly Buffer[]): Buffer =>
  Buffer.concat([int(items.length), ...items]);
const reply = (...parts: Buffer[]): Buffer => Buffer.concat(parts);
const uuidBuffer = (uuid: string): Buffer => Buffer.from(uuidBytes(uuid));

/** The error a procedure's reply carries instead of its values. */
class Refusal extends Error {
  constructor(readonly code: number) {
    super('refused by the fake daemon');
  }
}

export interface FakeDaemonMachine {
  uuid: string;
  name: string;
  running: boolean;
}

/** Calls that take a machine's job, and wait without end when QEMU does not answer. */
const jobCalls: ReadonlySet<Procedure> = new Set<Procedure>([
  'connectGetAllDomainStats',
  'domainCreateWithFlags',
  'domainGetBlockInfo',
  'domainGetBlockJobInfo',
  'domainGetDiskErrors',
  'domainMemoryStats',
  'domainResume',
  'domainShutdownFlags',
  'domainSnapshotCreateXml',
  'domainSuspend',
  'domainUndefineFlags',
]);

interface Waiting {
  machine: string;
  answer: (error: number | null) => void;
}

interface Peer {
  duplex: Duplex;
  /** Calls the daemon has read and not answered. */
  waiting: Set<Waiting>;
  /** Frames that arrived while the daemon had stopped reading. */
  unread: Buffer[];
  callbacks: number;
  /** The volume each upload stream writes, by the serial of its call. */
  uploads: Map<number, string>;
}

/**
 * A libvirt daemon that speaks the RPC protocol and keeps libvirtd's limits:
 * at `MAX_CLIENT_REQUESTS` waiting calls it stops reading a connection,
 * keepalive included. The calls that take the job of a machine in `hung` get
 * no answer until `release`, or until the machine is forced off. The statistics
 * of every machine wait for the first of them that no other call waits for.
 */
export class FakeDaemon {
  readonly machines: FakeDaemonMachine[];
  readonly pool = {
    name: 'images',
    uuid: '99999999-2222-4333-8444-555555555555',
  };
  /** The pool's volumes by name, with the bytes uploaded to each. */
  readonly volumes = new Map<string, Buffer>();
  readonly hung = new Set<string>();
  /** The most calls that waited at once, on one connection and on all of them. */
  readonly most = { onOneConnection: 0, total: 0 };
  /** Every call read, in order. */
  readonly calls: Procedure[] = [];
  readonly #peers = new Set<Peer>();

  constructor(
    machines: number,
    readonly libVersion = 12_010_000,
  ) {
    this.machines = Array.from({ length: machines }, (_, index) => ({
      uuid: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      name: `vm-${index}`,
      running: true,
    }));
  }

  readonly transport: HostTransport = {
    uri: 'qemu:///system',
    versionPolicy: productionVersionPolicy,
    open: (options: ConnectOptions, signal: AbortSignal) => {
      const [client, daemon] = duplexPair();
      this.#serve(daemon);
      return connect(client, { ...options, signal });
    },
  };

  /** Serves on a Unix socket, for a client in another process. */
  async listen(socketPath: string): Promise<Server> {
    const server = createServer((socket) => this.#serve(socket));
    server.listen(socketPath);
    await once(server, 'listening');
    return server;
  }

  get connections(): number {
    return this.#peers.size;
  }

  waiting(): number {
    return [...this.#peers].reduce((sum, { waiting }) => sum + waiting.size, 0);
  }

  /** Answers the calls that wait for a machine: with an error, or as if it woke up. */
  release(uuid: string, error: number | null = null): void {
    this.hung.delete(uuid);
    for (const peer of this.#peers) {
      for (const call of [...peer.waiting]) {
        if (call.machine === uuid) call.answer(error);
      }
    }
  }

  /** Sends a lifecycle event of the machine to every subscribed connection. */
  emitStarted(machine: FakeDaemonMachine): void {
    for (const { duplex, callbacks } of this.#peers) {
      if (callbacks === 0) continue;
      // The lifecycle subscription is the first one of a connection.
      const payload = reply(int(1), this.#domain(machine), int(2), int(0));
      duplex.write(this.#frame(LIFECYCLE_EVENT, Type.message, 0, 0, payload));
    }
  }

  dropConnections(): void {
    for (const { duplex } of this.#peers) duplex.destroy();
  }

  #serve(duplex: Duplex): void {
    const peer: Peer = {
      duplex,
      waiting: new Set(),
      unread: [],
      callbacks: 0,
      uploads: new Map(),
    };
    this.#peers.add(peer);
    let bytes = Buffer.alloc(0);
    duplex.on('data', (chunk: Buffer) => {
      bytes = Buffer.concat([bytes, chunk]);
      while (bytes.length >= 4 && bytes.length >= bytes.readUInt32BE(0)) {
        const length = bytes.readUInt32BE(0);
        peer.unread.push(bytes.subarray(4, length));
        bytes = bytes.subarray(length);
      }
      this.#read(peer);
    });
    duplex.on('error', () => undefined);
    duplex.on('close', () => this.#peers.delete(peer));
    duplex.on('end', () => duplex.destroy());
  }

  #read(peer: Peer): void {
    while (peer.waiting.size < MAX_CLIENT_REQUESTS) {
      const frame = peer.unread.shift();
      if (!frame) return;
      this.#handle(peer, frame);
    }
  }

  #handle(peer: Peer, frame: Buffer): void {
    const [program, , number, type, serial, status] = [0, 4, 8, 12, 16, 20].map(
      (offset) => frame.readUInt32BE(offset),
    );
    const payload = frame.subarray(24);
    if (program === KEEPALIVE_PROGRAM) {
      peer.duplex.write(
        this.#frame(2, Type.message, 0, 0, Buffer.alloc(0), program, 1),
      );
      return;
    }
    if (type === Type.stream) {
      this.#upload(peer, number, serial, status, payload);
      return;
    }
    const procedure = procedureOf.get(number);
    if (!procedure) throw new Error(`unknown procedure ${number}`);
    this.calls.push(procedure);
    const send = (error: number | null) => {
      let answer: Buffer;
      let answerStatus: number = Status.ok;
      try {
        if (error !== null) throw new Refusal(error);
        answer = this.#answer(peer, procedure, payload, serial);
      } catch (failure) {
        if (!(failure instanceof Refusal)) throw failure;
        answerStatus = Status.error;
        answer = this.#error(failure.code);
      }
      if (peer.duplex.destroyed) return;
      peer.duplex.write(
        this.#frame(number, Type.reply, serial, answerStatus, answer),
      );
    };
    const machine = this.#isAboutAll(procedure, payload)
      ? this.machines.find(
          ({ uuid }) => this.hung.has(uuid) && !this.#busy(uuid),
        )
      : this.machines.find(({ uuid }) => payload.includes(uuidBuffer(uuid)));
    if (!machine || !this.#waits(procedure, machine)) {
      send(null);
      return;
    }
    const call: Waiting = {
      machine: machine.uuid,
      answer: (error) => {
        peer.waiting.delete(call);
        send(error);
        this.#read(peer);
      },
    };
    peer.waiting.add(call);
    this.most.onOneConnection = Math.max(
      this.most.onOneConnection,
      peer.waiting.size,
    );
    this.most.total = Math.max(this.most.total, this.waiting());
  }

  /** Whether a payload asks for statistics without naming machines. */
  #isAboutAll(procedure: Procedure, payload: Buffer): boolean {
    return (
      procedure === 'connectGetAllDomainStats' && payload.readUInt32BE(0) === 0
    );
  }

  #busy(uuid: string): boolean {
    return [...this.#peers].some(({ waiting }) =>
      [...waiting].some(({ machine }) => machine === uuid),
    );
  }

  #waits(procedure: Procedure, { uuid }: FakeDaemonMachine): boolean {
    if (!this.hung.has(uuid)) return false;
    if (jobCalls.has(procedure)) return true;
    return procedure === 'domainGetXmlDesc' && this.libVersion >= 11_000_000
      ? this.#busy(uuid)
      : false;
  }

  #domain({ name, uuid, running }: FakeDaemonMachine): Buffer {
    return reply(text(name), uuidBuffer(uuid), int(running ? 1 : -1));
  }

  #volume(name: string): Buffer {
    return reply(text(this.pool.name), text(name), text(`/images/${name}`));
  }

  /** The volume a payload names. */
  #volumeIn(payload: Buffer): string {
    const name = [...this.volumes.keys()].find((volume) =>
      payload.includes(text(volume)),
    );
    if (name === undefined) throw new Refusal(ErrorNumber.ERR_NO_STORAGE_VOL);
    return name;
  }

  #answer(
    peer: Peer,
    procedure: Procedure,
    payload: Buffer,
    serial: number,
  ): Buffer {
    const machine = this.machines.find(({ uuid }) =>
      payload.includes(uuidBuffer(uuid)),
    );
    const found = () => {
      if (!machine) throw new Refusal(ErrorNumber.ERR_NO_DOMAIN);
      return machine;
    };
    const pool = reply(text(this.pool.name), uuidBuffer(this.pool.uuid));
    switch (procedure) {
      case 'authList':
        return list([]);
      case 'connectSupportsFeature':
        return int(1);
      case 'connectGetLibVersion':
        return hyper(BigInt(this.libVersion));
      case 'connectGetVersion':
        return hyper(9_002_000n);
      case 'connectGetHostname':
        return text('fake-host');
      case 'connectGetCapabilities':
        return text(
          "<capabilities><guest><arch name='x86_64'><domain type='kvm'/></arch></guest></capabilities>",
        );
      case 'connectOpen':
      case 'connectClose':
      case 'connectDomainEventCallbackDeregisterAny':
      case 'connectNetworkEventDeregisterAny':
      case 'connectStoragePoolEventDeregisterAny':
      case 'storagePoolRefresh':
      case 'domainShutdownFlags':
      case 'domainSuspend':
      case 'domainResume':
        return Buffer.alloc(0);
      case 'connectDomainEventCallbackRegisterAny':
      case 'connectNetworkEventRegisterAny':
      case 'connectStoragePoolEventRegisterAny':
        peer.callbacks += 1;
        return int(peer.callbacks);
      case 'connectListAllDomains':
        return reply(
          list(this.machines.map((each) => this.#domain(each))),
          int(this.machines.length),
        );
      case 'connectListAllNetworks':
        return reply(list([]), int(0));
      case 'connectListAllStoragePools':
        return reply(list([pool]), int(1));
      case 'connectGetAllDomainStats':
        if (this.#isAboutAll(procedure, payload))
          return list(
            this.machines
              .filter(({ running }) => running)
              .map((each) =>
                reply(
                  this.#domain(each),
                  list([reply(text('cpu.time'), int(4), hyper(1n))]),
                ),
              ),
          );
        return list([
          reply(
            this.#domain(found()),
            list([reply(text('state.state'), int(1), int(1))]),
          ),
        ]);
      case 'domainLookupByUuid':
        return this.#domain(found());
      case 'domainIsPersistent':
      case 'domainGetAutostart':
        return int(found() ? 1 : 0);
      case 'domainGetState':
        return reply(int(found().running ? 1 : 5), int(0));
      case 'domainGetControlInfo':
        return reply(
          int(
            this.#busy(found().uuid)
              ? DomainControlState.JOB
              : DomainControlState.OK,
          ),
          int(0),
          hyper(0n),
        );
      case 'domainGetXmlDesc':
        return text(
          `<domain type='kvm'><name>${found().name}</name><uuid>${found().uuid}</uuid><memory unit='KiB'>1024</memory><vcpu>1</vcpu><os><type arch='x86_64' machine='q35'>hvm</type></os></domain>`,
        );
      case 'domainCreateWithFlags':
        found().running = true;
        return this.#domain(found());
      case 'domainDestroyFlags':
        // Ends QEMU before it takes the job, which fails what waited for it.
        found().running = false;
        this.release(found().uuid, ErrorNumber.ERR_OPERATION_FAILED);
        return Buffer.alloc(0);
      case 'domainUndefineFlags':
        this.machines.splice(this.machines.indexOf(found()), 1);
        return Buffer.alloc(0);
      case 'storagePoolLookupByUuid':
        return pool;
      case 'storagePoolGetInfo':
        return reply(int(2), hyper(100n), hyper(10n), hyper(90n));
      case 'storagePoolGetAutostart':
        return int(1);
      case 'storagePoolGetXmlDesc':
        return text(
          `<pool type='dir'><name>images</name><target><path>/images</path></target></pool>`,
        );
      case 'storageVolLookupByName':
        return this.#volume(this.#volumeIn(payload));
      case 'storageVolCreateXml': {
        const name = /<name>([^<]*)<\/name>/.exec(payload.toString())?.[1];
        if (!name) throw new Refusal(ErrorNumber.ERR_XML_ERROR);
        this.volumes.set(name, Buffer.alloc(0));
        return this.#volume(name);
      }
      case 'storageVolDelete':
        this.volumes.delete(this.#volumeIn(payload));
        return Buffer.alloc(0);
      case 'storageVolUpload':
        peer.uploads.set(serial, this.#volumeIn(payload));
        return Buffer.alloc(0);
      default:
        throw new Refusal(ErrorNumber.ERR_NO_SUPPORT);
    }
  }

  #upload(
    peer: Peer,
    number: number,
    serial: number,
    status: number,
    payload: Buffer,
  ): void {
    if (status === Status.continue) {
      const name = peer.uploads.get(serial) ?? '';
      const written = this.volumes.get(name) ?? Buffer.alloc(0);
      this.volumes.set(name, Buffer.concat([written, payload]));
      return;
    }
    peer.duplex.write(
      this.#frame(number, Type.stream, serial, Status.ok, Buffer.alloc(0)),
    );
  }

  #error(code: number): Buffer {
    const none = int(0);
    return reply(
      int(code),
      int(10),
      reply(int(1), text('refused by the fake daemon')),
      int(2),
      none,
      none,
      none,
      none,
      int(-1),
      int(-1),
      none,
    );
  }

  #frame(
    procedure: number,
    type: number,
    serial: number,
    status: number,
    payload: Buffer,
    program: number = REMOTE_PROGRAM,
    version = 1,
  ): Buffer {
    const header = Buffer.alloc(28);
    [
      header.length + payload.length,
      program,
      version,
      procedure,
      type,
      serial,
      status,
    ].forEach((word, index) => header.writeUInt32BE(word, index * 4));
    return Buffer.concat([header, payload]);
  }
}
