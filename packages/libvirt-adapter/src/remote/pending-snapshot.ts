import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostSnapshot } from '../contracts/libvirt-inventory.port';
import { libvirtOperations } from '../operations/libvirt-operations';
import type { InventoryFrame } from './inventory-frames';

type SnapshotPart = Extract<
  InventoryFrame,
  { type: 'machine' | 'network' | 'pool' }
>;

/**
 * A snapshot whose parts are still arriving. It fails with `Timeout` when its
 * end takes longer than reading it with a call may, so parts do not pile up.
 */
export class PendingSnapshot {
  readonly result: Promise<HostSnapshot>;
  readonly #parts: HostSnapshot = { machines: [], networks: [], pools: [] };
  readonly #timer: NodeJS.Timeout;
  #resolve!: (snapshot: HostSnapshot) => void;
  #reject!: (error: unknown) => void;
  #settled = false;

  constructor() {
    this.result = new Promise((resolve, reject) => {
      this.#resolve = resolve;
      this.#reject = reject;
    });
    // Nobody may have asked for it.
    this.result.catch(() => undefined);
    this.#timer = setTimeout(
      () => this.fail(new LibvirtAdapterError('Timeout')),
      libvirtOperations.inventory.readHostSnapshot.deadlineMs,
    );
  }

  add(part: SnapshotPart): void {
    if (this.#settled) return;
    switch (part.type) {
      case 'machine':
        this.#parts.machines.push(part.machine);
        return;
      case 'network':
        this.#parts.networks.push(part.network);
        return;
      case 'pool':
        this.#parts.pools.push(part.pool);
    }
  }

  complete(): void {
    this.#settle(() => this.#resolve(this.#parts));
  }

  fail(error: unknown): void {
    this.#settle(() => this.#reject(error));
  }

  #settle(finish: () => void) {
    if (this.#settled) return;
    this.#settled = true;
    clearTimeout(this.#timer);
    finish();
  }
}
