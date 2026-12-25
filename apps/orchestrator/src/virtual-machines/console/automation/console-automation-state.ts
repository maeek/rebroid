import { Injectable } from '@nestjs/common';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import type { ConsoleAutomationHold } from '../../../console-sessions/vnc/console-session-policy';

/** What the domain says about automation on a machine's console. */
export interface ConsoleAutomationView {
  automation: 'idle' | 'active';
  viewerInput: 'allow' | 'block';
}

const idle: ConsoleAutomationView = {
  automation: 'idle',
  viewerInput: 'allow',
};

/** One key for a machine in the maps of its automation. */
export const automationKeyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;

export type ConsoleAutomationListener = (
  ref: MachineRef,
  view: ConsoleAutomationView,
) => void;

interface Entry {
  ref: MachineRef;
  /** Set while an automation is connected: what its leases ask for. */
  connected?: 'allow' | 'block';
  /** The runs that keep viewers out, connected or not. */
  runs: number;
}

/**
 * Which machines have an automation holding their console, and whether
 * viewers' input is blocked. The automation console and the workflows write
 * it; the viewer pipe and the live stream read it.
 */
@Injectable()
export class ConsoleAutomationState {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<ConsoleAutomationListener>();

  viewOf(ref: MachineRef): ConsoleAutomationView {
    const entry = this.entries.get(automationKeyOf(ref));
    if (!entry) return idle;
    return {
      automation: 'active',
      viewerInput:
        entry.runs > 0 || entry.connected === 'block' ? 'block' : 'allow',
    };
  }

  holdOf(ref: MachineRef): ConsoleAutomationHold {
    const { automation, viewerInput } = this.viewOf(ref);
    return {
      resizeLocked: automation === 'active',
      blockInput: viewerInput === 'block',
    };
  }

  /** The key of every machine that an automation holds now. */
  held(): IterableIterator<string> {
    return this.entries.keys();
  }

  /** Every machine that an automation holds now. */
  activeViews(): { ref: MachineRef; view: ConsoleAutomationView }[] {
    return [...this.entries.values()].map(({ ref }) => ({
      ref,
      view: this.viewOf(ref),
    }));
  }

  /** An automation is connected to the machine's console, or its leases ask for something else. */
  activate(ref: MachineRef, viewerInput: 'allow' | 'block') {
    this.change(ref, (entry) => {
      entry.connected = viewerInput;
    });
  }

  deactivate(ref: MachineRef) {
    this.change(ref, (entry) => {
      entry.connected = undefined;
    });
  }

  /**
   * Keeps viewers' input blocked until the returned function is called, also
   * while the machine is off and nothing is connected to its console.
   */
  blockForRun(ref: MachineRef): () => void {
    this.change(ref, (entry) => {
      entry.runs += 1;
    });
    let isHeld = true;
    return () => {
      if (!isHeld) return;
      isHeld = false;
      this.change(ref, (entry) => {
        entry.runs -= 1;
      });
    };
  }

  subscribe(listener: ConsoleAutomationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Announces only what viewers can notice. */
  private change(ref: MachineRef, apply: (entry: Entry) => void) {
    const key = automationKeyOf(ref);
    const before = this.viewOf(ref);
    const entry = this.entries.get(key) ?? { ref: { ...ref }, runs: 0 };
    apply(entry);
    if (entry.runs === 0 && !entry.connected) this.entries.delete(key);
    else this.entries.set(key, entry);
    const view = this.viewOf(ref);
    if (
      view.automation === before.automation &&
      view.viewerInput === before.viewerInput
    )
      return;
    for (const listener of [...this.listeners]) listener(ref, view);
  }
}
