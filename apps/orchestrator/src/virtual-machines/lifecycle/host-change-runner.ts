import { Inject, Injectable } from '@nestjs/common';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import type { HostId } from '@rebroid/libvirt-adapter/contracts';

/** What a change is about; a `create` kind covers the objects of a host that have no UUID yet. */
type HostObject =
  | { kind: 'machine' | 'network' | 'pool'; hostId: HostId; uuid: string }
  | { kind: 'network-create' | 'pool-create'; hostId: HostId };

const keyOf = (object: HostObject) =>
  [
    object.kind,
    object.hostId,
    ...('uuid' in object ? [object.uuid.toLowerCase()] : []),
  ].join('/');

/**
 * Runs every change of a host's machines, networks and storage pools. A change
 * is admitted work of kind `vm_change`, so a restore refuses new ones and
 * waits for those running. Changes of one object run one at a time in the
 * order they arrive; different objects do not wait for each other.
 */
@Injectable()
export class HostChangeRunner {
  private readonly queue = new KeyedSerialQueue<string>();

  constructor(
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
  ) {}

  /** Never call it from work it already runs: use `runAdmitted` there. */
  run<T>(object: HostObject, work: () => Promise<T>): Promise<T> {
    return this.admission.admit('vm_change', () =>
      this.runAdmitted(object, work),
    );
  }

  /**
   * Runs a change that waits for no other: turning a machine off by force is
   * what ends the change that would hold it up.
   */
  runAtOnce<T>(work: () => Promise<T>): Promise<T> {
    return this.admission.admit('vm_change', work);
  }

  /**
   * Queues a step of work that is already admitted, on another object than
   * that work holds. Admission refuses everything once a restore started, so
   * asking for it again would fail the admitted work the restore waits for.
   */
  runAdmitted<T>(object: HostObject, work: () => Promise<T>): Promise<T> {
    return this.queue.run(keyOf(object), work);
  }
}
