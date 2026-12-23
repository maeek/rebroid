import type { MachineConsoleInfo } from '@rebroid/core/virtual-machines/console';
import type { VmConsoleInfo } from '../console/vm-console.service';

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
      reason: 'reason' in clipboard ? clipboard.reason : null,
    },
    keyboardLayout: info.keyboardLayout,
    automation: info.automation,
  };
};
