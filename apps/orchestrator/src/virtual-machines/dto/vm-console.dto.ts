import { ApiProperty } from '@nestjs/swagger';
import {
  keyboardLayoutIds,
  type KeyboardLayoutId,
} from '@rebroid/rfb/keyboard';
import { IsIn, IsString } from 'class-validator';
import type {
  ConsoleSetupAppliesAt,
  MachineConsoleInfo,
} from '../../libvirt/contracts/libvirt-console.port';
import type { VmConsoleInfo } from '../console/vm-console.service';

const vncStates = [
  'ready',
  'restart-required',
  'setup-required',
  'unreachable',
] as const satisfies readonly MachineConsoleInfo['vnc']['state'][];

const vncReasons = [
  'no-vnc',
  'tcp-listen',
  'not-shared',
  'outside-mounts',
] as const;

const clipboardStates = [
  'agent-connected',
  'agent-disconnected',
  'unavailable',
] as const satisfies readonly MachineConsoleInfo['clipboard']['state'][];

const clipboardReasons = [
  'no-channel',
  'spice-agent-channel',
  'host-too-old',
  'copypaste-off',
] as const;

export class ConsoleVncDto {
  @ApiProperty({
    enum: vncStates,
    description:
      '`ready`: the console can open. `restart-required`: the machine’s definition is set up but the running machine has to restart first. `setup-required` and `unreachable`: see `reason`.',
  })
  state!: MachineConsoleInfo['vnc']['state'];

  @ApiProperty({
    enum: vncReasons,
    nullable: true,
    description:
      'Why a console that is not ready is not: `no-vnc`, `tcp-listen` and `not-shared` need a console setup; `outside-mounts` means the socket is outside the directories this orchestrator can reach. Null otherwise.',
  })
  reason!: (typeof vncReasons)[number] | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'Whether the machine has a VNC password set outside Rebroid. Null unless `state` is `ready`. The password itself is never returned.',
  })
  hasPassword!: boolean | null;
}

export class ConsoleClipboardDto {
  @ApiProperty({ enum: clipboardStates })
  state!: MachineConsoleInfo['clipboard']['state'];

  @ApiProperty({
    enum: clipboardReasons,
    nullable: true,
    description:
      'Why the clipboard is unavailable (`state` is `unavailable`): no agent channel, SPICE owns the agent channel, the host has libvirt older than 8.4 or QEMU older than 6.1, or the agent channel does not share the clipboard (console setup turns it on). Null otherwise.',
  })
  reason!: (typeof clipboardReasons)[number] | null;
}

/** Whether an automation holds a machine's console. */
export class ConsoleAutomationDto {
  @ApiProperty({
    enum: ['idle', 'active'],
    description:
      '`active` while an automation holds the console and its resolution: viewers cannot resize it.',
  })
  automation!: 'idle' | 'active';

  @ApiProperty({
    enum: ['allow', 'block'],
    description:
      '`block`: viewers’ key and pointer input is dropped while an automation holds the console. Their view and clipboard are unaffected. `allow` while idle.',
  })
  viewerInput!: 'allow' | 'block';
}

/** What a machine's console can do now and after its next start. */
export class MachineConsoleInfoDto {
  @ApiProperty({ type: ConsoleVncDto }) vnc!: ConsoleVncDto;

  @ApiProperty({
    enum: ['tablet', 'relative-only'],
    description:
      '`tablet` when the machine has an absolute pointer; `relative-only` otherwise, so a viewer has to capture the pointer.',
  })
  pointer!: MachineConsoleInfo['pointer'];

  @ApiProperty({ type: ConsoleClipboardDto }) clipboard!: ConsoleClipboardDto;

  @ApiProperty({
    enum: keyboardLayoutIds,
    description:
      'The keyboard layout of the guest, which automations type with. `us` when none was set.',
  })
  keyboardLayout!: KeyboardLayoutId;

  @ApiProperty({
    type: ConsoleAutomationDto,
    description:
      'Whether an automation holds the machine’s console now, and whether it blocks viewers’ key and pointer input.',
  })
  automation!: ConsoleAutomationDto;
}

export class UpdateConsoleSettingsDto {
  @ApiProperty({
    enum: keyboardLayoutIds,
    description: 'The keyboard layout of the guest.',
  })
  @IsString()
  @IsIn(keyboardLayoutIds)
  keyboardLayout!: KeyboardLayoutId;
}

export class ConsoleSettingsDto {
  @ApiProperty({ enum: keyboardLayoutIds }) keyboardLayout!: KeyboardLayoutId;
}

export class ConsoleSetupResponseDto {
  @ApiProperty({
    enum: ['next-start', 'already'],
    description:
      '`next-start`: the machine’s definition is set up (or was changed) and the console works from the next start; a running machine has to be restarted, which Rebroid never does itself. `already`: nothing to do.',
  })
  appliesAt!: ConsoleSetupAppliesAt;
}

export const machineConsoleInfoDto = (
  info: VmConsoleInfo,
): MachineConsoleInfoDto => {
  const { vnc, clipboard } = info;
  return {
    vnc: {
      state: vnc.state,
      reason: 'reason' in vnc ? vnc.reason : null,
      hasPassword: vnc.state === 'ready' ? vnc.passwordSet : null,
    },
    pointer: info.pointer,
    clipboard: {
      state: clipboard.state,
      reason: 'reason' in clipboard ? clipboard.reason : null,
    },
    keyboardLayout: info.keyboardLayout,
    automation: info.automation,
  };
};
