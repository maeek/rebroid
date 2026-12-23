import type { MachineConsoleInfo } from '@rebroid/libvirt-adapter/contracts';

/** Why Rebroid cannot open the console of a running machine, and what it takes. Nothing when it can. */
export const consoleProblemOf = ({
  state,
}: MachineConsoleInfo['vnc']): string | undefined => {
  switch (state) {
    case 'ready':
      return undefined;
    case 'setup-required':
      return 'The console of the virtual machine is not set up. Set it up on the Console page of the machine, then shut the machine down and start it.';
    case 'restart-required':
      return 'The console of the virtual machine is set up, but works only after the machine was shut down and started.';
    case 'unreachable':
      return 'Rebroid cannot reach the console of the virtual machine: its socket is outside the directories that Rebroid can open.';
  }
};
