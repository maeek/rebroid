import type { MachineConsoleInfo } from '@rebroid/core/virtual-machines/console';
import type { VmConsoleInfo } from '../console/vm-console.service';

const clipboardReasonOf = (
  clipboard: VmConsoleInfo['clipboard'],
): MachineConsoleInfo['clipboard']['reason'] => {
  if (clipboard.state !== 'unavailable') return null;
  return clipboard.afterRestart ? 'restart-required' : clipboard.reason;
};

export const machineConsoleInfoDto = (
  info: VmConsoleInfo,
): MachineConsoleInfo => {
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
      reason: clipboardReasonOf(clipboard),
    },
    keyboardLayout: info.keyboardLayout,
    automation: info.automation,
  };
};
