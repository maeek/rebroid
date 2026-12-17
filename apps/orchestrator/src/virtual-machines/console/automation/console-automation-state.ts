import { Injectable } from '@nestjs/common';
import type { MachineRef } from '../../../libvirt/contracts/libvirt-host';
import type { ConsoleAutomationHold } from '../sessions/console-session-policy';

/** What the domain says about automation on a machine's console. */
export interface ConsoleAutomationView {
  automation: 'idle' | 'active';
  viewerInput: 'allow' | 'block';
}

const idle: ConsoleAutomationView = {
  automation: 'idle',
  viewerInput: 'allow',
};

const keyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;

export type ConsoleAutomationListener = (
  ref: MachineRef,
  view: ConsoleAutomationView,
) => void;

/**
 * Which machines have an automation holding their console, and whether
 * viewers' input is blocked. The automation console writes it; the viewer
 * pipe and the VM event stream read it.
 */
@Injectable()
export class ConsoleAutomationState {
  private readonly active = new Map<
    string,
    { ref: MachineRef; viewerInput: 'allow' | 'block' }
  >();
  private readonly listeners = new Set<ConsoleAutomationListener>();

  viewOf(ref: MachineRef): ConsoleAutomationView {
    const entry = this.active.get(keyOf(ref));
    return entry
      ? { automation: 'active', viewerInput: entry.viewerInput }
      : idle;
  }

  holdOf(ref: MachineRef): ConsoleAutomationHold {
    const entry = this.active.get(keyOf(ref));
    return {
      resizeLocked: entry !== undefined,
      blockInput: entry?.viewerInput === 'block',
    };
  }

  /** Every machine that is leased now. */
  activeViews(): { ref: MachineRef; view: ConsoleAutomationView }[] {
    return [...this.active.values()].map(({ ref, viewerInput }) => ({
      ref,
      view: { automation: 'active', viewerInput },
    }));
  }

  /** Marks the machine leased; announces only a change. */
  activate(ref: MachineRef, viewerInput: 'allow' | 'block') {
    const key = keyOf(ref);
    const before = this.active.get(key);
    if (before?.viewerInput === viewerInput) return;
    this.active.set(key, { ref: { ...ref }, viewerInput });
    this.announce(ref);
  }

  deactivate(ref: MachineRef) {
    if (this.active.delete(keyOf(ref))) this.announce(ref);
  }

  subscribe(listener: ConsoleAutomationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private announce(ref: MachineRef) {
    const view = this.viewOf(ref);
    for (const listener of [...this.listeners]) listener(ref, view);
  }
}
