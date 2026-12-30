import { Inject, Injectable } from '@nestjs/common';
import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers';
import type { KeyboardLayoutId } from '@rebroid/rfb/keyboard';
import {
  LIBVIRT_CONSOLE,
  LibvirtAdapterError,
  type ConsoleSetupResult,
  type LibvirtConsolePort,
  type MachineConsoleInfo,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { screenPreviewOf } from '../../common/screen-preview';
import { ScreenPreviewCache } from '../../common/screen-preview-cache';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { MachineActionContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import type { Caller } from '../scope/caller';
import {
  ConsoleAutomationState,
  type ConsoleAutomationView,
} from './automation/console-automation-state';

/** What a machine's console can do, and the keyboard layout its automations type with. */
export type VmConsoleInfo = MachineConsoleInfo & {
  keyboardLayout: KeyboardLayoutId;
  automation: ConsoleAutomationView;
};

/**
 * The console of a machine as the domain sees it: what it can do, and the
 * changes Rebroid makes to a machine's definition for it.
 */
@Injectable()
export class VmConsoleService {
  private readonly previews = new ScreenPreviewCache();

  constructor(
    @Inject(LIBVIRT_CONSOLE) private readonly console: LibvirtConsolePort,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
    private readonly metadata: MachineMetadataService,
    private readonly automation: ConsoleAutomationState,
  ) {}

  /** `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  async info(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<VmConsoleInfo> {
    this.model.assertVisible(caller, ref);
    const info = await this.console.getConsoleInfo(ref, signal);
    return {
      ...info,
      keyboardLayout: this.metadata.keyboardLayoutOf(ref),
      automation: this.automation.viewOf(ref),
    };
  }

  /** A small picture of the screen of a running machine. `NotFound` as for `info`. */
  async screenshot(caller: Caller, ref: MachineRef): Promise<ScreenPreview> {
    this.model.assertVisible(caller, ref);
    // The last picture of a machine that has stopped since is not of its screen.
    if (!this.model.activeMachines(ref.hostId).includes(ref.uuid))
      return this.takeScreenshot(ref);
    return this.previews.read(`${ref.hostId}/${ref.uuid}`, () =>
      this.takeScreenshot(ref),
    );
  }

  private async takeScreenshot(ref: MachineRef): Promise<ScreenPreview> {
    const { pngBase64 } = await this.console.screenshot(ref);
    return screenPreviewOf(Buffer.from(pngBase64, 'base64'), 'desktop').catch(
      () => {
        // What the host's agent sent is no picture.
        throw new LibvirtAdapterError('Unsupported');
      },
    );
  }

  /**
   * Sets the keyboard layout of the machine's guest, for the owner or `all`.
   * It is Rebroid's own record about the machine, not libvirt configuration,
   * so it needs no queue slot and leaves no activity entry. A 400 for a layout
   * the keyboard tables do not have.
   */
  setKeyboardLayout(
    caller: Caller,
    ref: MachineRef,
    layout: unknown,
  ): Promise<KeyboardLayoutId> {
    return this.metadata.setKeyboardLayout(caller, ref, layout);
  }

  /**
   * Sets the machine's definition up for the console. It is a machine change:
   * admitted as `vm_change` (refused during a restore), queued behind the
   * machine's other changes and recorded in the activity log as
   * "Console set up". A running machine is never restarted.
   */
  setUp(
    context: MachineActionContext,
    ref: MachineRef,
  ): Promise<ConsoleSetupResult> {
    return this.edit(context, ref, (machine, signal) =>
      this.console.setUpConsole(machine, signal),
    );
  }

  /**
   * Gives the clipboard of a machine whose guest agent belongs to SPICE to
   * this console. It is a setup of the console like `setUp`, and apart from it
   * because SPICE viewers of the machine lose their clipboard.
   */
  takeClipboard(
    context: MachineActionContext,
    ref: MachineRef,
  ): Promise<ConsoleSetupResult> {
    return this.edit(context, ref, (machine, signal) =>
      this.console.takeClipboard(machine, signal),
    );
  }

  private edit(
    context: MachineActionContext,
    ref: MachineRef,
    change: (
      machine: MachineRef,
      signal?: AbortSignal,
    ) => Promise<ConsoleSetupResult>,
  ): Promise<ConsoleSetupResult> {
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'console-setup' },
      change,
      ({ appliesAt }) => ({ appliesAt }),
    );
  }
}
