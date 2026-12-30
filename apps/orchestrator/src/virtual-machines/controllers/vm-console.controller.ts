import { Body, Get, HttpCode, Post, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import {
  type ScreenPreview,
  screenPreviewSchema,
} from '@rebroid/core/contracts/shared-answers';
import {
  type ConsoleSettings,
  consoleSettingsSchema,
  type ConsoleSetupResponse,
  consoleSetupResponseSchema,
  type MachineConsoleInfo,
  machineConsoleInfoSchema,
  type UpdateConsoleSettings,
  updateConsoleSettingsSchema,
} from '@rebroid/core/virtual-machines/console';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { VmConsoleService } from '../console/vm-console.service';
import { machineConsoleInfoDto } from '../dto/vm-console.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** The console of a machine: what it can do, and its setup. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/console',
)
export class VmConsoleController {
  constructor(private readonly console: VmConsoleService) {}

  @Get()
  @ApiOperation({
    summary:
      'Reads what a machine’s console can do now and after its next start, from the machine’s live and stored definitions. Never includes the socket path or the password. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: machineConsoleInfoSchema })
  async info(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineConsoleInfo> {
    return machineConsoleInfoDto(await this.console.info(caller, ref));
  }

  @Get('screenshot')
  @ApiOperation({
    summary:
      'A small picture of what the machine’s first screen shows, no side longer than 640 pixels. The hypervisor takes it, so it needs no console setup and no open console. Not found outside the caller’s scope; 409 when the machine is shut off.',
  })
  @ApiOkResponse({ standardSchema: screenPreviewSchema })
  screenshot(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<ScreenPreview> {
    return this.console.screenshot(caller, ref);
  }

  @Post('setup')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Edits the machine’s stored definition so the console works: VNC on a Unix socket, shared, a USB tablet and, where the host supports it, a clipboard channel. Everything else stays. It never restarts a running machine, which gets the change at its next start. Not found outside the caller’s scope; 409 during a restore; 422 for a transient machine, which has no stored definition.',
  })
  @ApiOkResponse({ standardSchema: consoleSetupResponseSchema })
  async setUp(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<ConsoleSetupResponse> {
    const { appliesAt } = await this.console.setUp(userContext(caller), ref);
    return { appliesAt };
  }

  @Post('clipboard')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Moves the clipboard of a machine whose guest agent channel belongs to SPICE to its console, by changing the kind of that channel in the stored definition. Viewers that use SPICE lose their clipboard with the machine. It never restarts a running machine, which gets the change at its next start. Not found outside the caller’s scope; 409 during a restore; 422 for a transient machine, or a host with libvirt older than 8.4 or QEMU older than 6.1.',
  })
  @ApiOkResponse({ standardSchema: consoleSetupResponseSchema })
  async takeClipboard(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<ConsoleSetupResponse> {
    const { appliesAt } = await this.console.takeClipboard(
      userContext(caller),
      ref,
    );
    return { appliesAt };
  }

  @Put('settings')
  @ApiOperation({
    summary:
      'Sets the keyboard layout of the machine’s guest, which automations type with. For the machine’s owner or `all`; the machine must be in a connected host’s snapshot. 400 for a layout that is not in the list; not found outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: consoleSettingsSchema })
  async putSettings(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: updateConsoleSettingsSchema }) dto: UpdateConsoleSettings,
  ): Promise<ConsoleSettings> {
    return {
      keyboardLayout: await this.console.setKeyboardLayout(
        caller,
        ref,
        dto.keyboardLayout,
      ),
    };
  }
}
