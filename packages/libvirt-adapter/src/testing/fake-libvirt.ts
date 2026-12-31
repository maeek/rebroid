import { vi } from 'vitest';
import {
  ConnectionClosedError,
  LibvirtError,
  type ConnectOptions,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
import pLimit from 'p-limit';
import type { HostCallFunction } from '../connection/host-call';
import type { VersionPolicy } from '../connection/host-info';
import { productionVersionPolicy } from '../connection/host-info';
import type { HostTransport } from '../connection/host-transport';

const capabilitiesWithKvm =
  "<capabilities><guest><arch name='x86_64'><domain type='qemu'/><domain type='kvm'/></arch></guest></capabilities>";

export interface FakeHostFacts {
  /** libvirt version as the daemon packs it. */
  libVersion: number;
  /** The hypervisor version as the daemon packs it. */
  hypervisorVersion: number;
  hostname: string;
  capabilities: string;
}

export const supportedHostFacts = (): FakeHostFacts => ({
  libVersion: 10_002_000,
  hypervisorVersion: 8_002_000,
  hostname: 'kvm-host',
  capabilities: capabilitiesWithKvm,
});

/**
 * The part of `LibvirtClient` the connection layer uses, scripted by a test.
 * Cast with `asClient` where a `LibvirtClient` is expected.
 */
export class FakeLibvirtClient {
  readonly libVersion: number;
  readonly closed: Promise<ConnectionClosedError>;
  readonly closeSpy = vi.fn();
  #end!: (error: ConnectionClosedError) => void;
  isClosed = false;

  constructor(readonly facts: FakeHostFacts = supportedHostFacts()) {
    this.libVersion = facts.libVersion;
    this.closed = new Promise((resolve) => {
      this.#end = resolve;
    });
  }

  connectGetHostname = vi.fn(async () => ({ hostname: this.facts.hostname }));
  connectGetVersion = vi.fn(async () => ({
    hvVer: BigInt(this.facts.hypervisorVersion),
  }));
  connectGetCapabilities = vi.fn(async () => ({
    capabilities: this.facts.capabilities,
  }));

  async close() {
    this.closeSpy();
    this.drop('local-close');
  }

  /** The connection ends the way a daemon restart or a keepalive timeout would. */
  drop(reason: ConnectionClosedError['reason'] = 'socket-closed') {
    this.isClosed = true;
    this.#end(new ConnectionClosedError(reason, 'fake connection closed'));
  }
}

export const asClient = (client: FakeLibvirtClient) =>
  client as unknown as LibvirtClient;

/** Runs one host call on `client` itself; its slow calls go one after another, as on a host. */
export const callOn = <T>(
  client: object,
  fn: HostCallFunction<T>,
): Promise<T> => {
  const libvirt = client as LibvirtClient;
  const { signal } = new AbortController();
  const one = pLimit(1);
  return fn(libvirt, signal, (task) => one(() => task(libvirt, signal)));
};

/** A libvirt error as the daemon reports it. */
export const libvirtError = (code: number, message = 'raw libvirt message') =>
  new LibvirtError({
    code,
    domain: 10,
    message,
    level: 2,
    dom: null,
    str1: null,
    str2: null,
    str3: null,
    int1: -1,
    int2: -1,
    net: null,
  });

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

export const deferred = <T = void>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

type OpenOutcome = () => Promise<FakeLibvirtClient>;

/**
 * A transport whose connection attempts a test scripts. Without a script every
 * attempt opens a fresh `FakeLibvirtClient`.
 */
export class FakeTransport implements HostTransport {
  readonly uri = 'qemu:///fake';
  readonly opened: FakeLibvirtClient[] = [];
  readonly openTimes: number[] = [];
  readonly signals: AbortSignal[] = [];
  readonly optionsSeen: ConnectOptions[] = [];
  readonly #script: OpenOutcome[] = [];
  facts: FakeHostFacts = supportedHostFacts();

  constructor(
    readonly versionPolicy: VersionPolicy = productionVersionPolicy,
  ) {}

  /** The next attempt runs this instead of the default. */
  enqueue(outcome: OpenOutcome) {
    this.#script.push(outcome);
  }

  enqueueFailure(error: unknown, times = 1) {
    for (let index = 0; index < times; index += 1) {
      this.enqueue(() => Promise.reject(error));
    }
  }

  async open(options: ConnectOptions, signal: AbortSignal) {
    this.openTimes.push(Date.now());
    this.signals.push(signal);
    this.optionsSeen.push(options);
    const scripted = this.#script.shift();
    const client = await (scripted?.() ??
      Promise.resolve(new FakeLibvirtClient({ ...this.facts })));
    this.opened.push(client);
    return asClient(client);
  }

  /** Clients opened and not closed, in the order they opened. */
  get live() {
    return this.opened.filter((client) => !client.isClosed);
  }
}
