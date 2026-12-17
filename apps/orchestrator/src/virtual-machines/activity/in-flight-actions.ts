import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import type { MachineAction, MachineActor } from '../lifecycle/machine-actions';
import {
  eventsProducedBy,
  eventWindowMs,
  type ReportedTransition,
} from './activity-rules';

const keyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;

interface Operation {
  action: MachineAction;
  actor: MachineActor;
  /** The events the action still has to explain. */
  expected: Set<ReportedTransition>;
  /** Until when an ended action explains events; null while it runs. */
  until: number | null;
}

/**
 * The actions Rebroid runs on machines, so that the libvirt events they cause
 * are not mistaken for changes made outside Rebroid.
 *
 * An action explains the events it is known to produce while it runs and for
 * a short window after it ends (`eventWindowMs`, longer for a shutdown). Each
 * expected event is explained once, so a second change of the same kind inside
 * the window is still reported. Pure state: the caller passes the time.
 */
export class InFlightActions {
  private readonly operations = new Map<string, Set<Operation>>();

  /** An action starts; returns what to call when it ends. */
  begin(
    ref: MachineRef,
    action: MachineAction,
    actor: MachineActor,
  ): { end(now: number, completed: boolean): void } {
    const key = keyOf(ref);
    const operation: Operation = {
      action,
      actor,
      expected: new Set(eventsProducedBy(action)),
      until: null,
    };
    const forMachine = this.operations.get(key) ?? new Set<Operation>();
    forMachine.add(operation);
    this.operations.set(key, forMachine);
    return {
      end: (now, completed) => {
        if (completed) {
          operation.until = now + eventWindowMs(action);
        } else {
          this.remove(key, operation);
        }
      },
    };
  }

  /**
   * Whether an action explains this event, and which. The explained event is
   * used up.
   */
  explain(
    ref: MachineRef,
    change: ReportedTransition,
    now: number,
  ): { action: MachineAction; actor: MachineActor } | undefined {
    const key = keyOf(ref);
    const forMachine = this.operations.get(key);
    if (!forMachine) return undefined;
    for (const operation of [...forMachine]) {
      if (operation.until !== null && operation.until < now) {
        this.remove(key, operation);
      }
    }
    for (const operation of this.operations.get(key) ?? []) {
      if (operation.expected.delete(change)) {
        return { action: operation.action, actor: operation.actor };
      }
    }
    return undefined;
  }

  /** Drops what has expired, for machines nobody has an event for. */
  sweep(now: number): void {
    for (const [key, forMachine] of this.operations) {
      for (const operation of forMachine) {
        if (operation.until !== null && operation.until < now) {
          this.remove(key, operation);
        }
      }
    }
  }

  private remove(key: string, operation: Operation) {
    const forMachine = this.operations.get(key);
    forMachine?.delete(operation);
    if (forMachine?.size === 0) this.operations.delete(key);
  }
}
